import { FastifyInstance } from "fastify";
import { z } from "zod";
import { pgPool } from "../db/clients";
import { evaluateOutput, EvalCriterion } from "../services/evaluator";
import { runPromptInference } from "../services/llmRunner";

const RunEvalSchema = z.object({
  project_id: z.string().uuid().default("11111111-1111-1111-1111-111111111111"),
  dataset_id: z.string().uuid(),
  prompt_version_id: z.string().uuid(),
  name: z.string().min(1),
  model_override: z.string().optional(),
  evaluators: z
    .array(
      z.object({
        type: z.enum([
          "contains_keywords",
          "json_valid",
          "latency_under_ms",
          "tool_trajectory_match",
          "llm_judge",
        ]),
        keywords: z.array(z.string()).optional(),
        maxMs: z.number().optional(),
        rubric: z.string().optional(),
      })
    )
    .default([{ type: "llm_judge" }, { type: "latency_under_ms", maxMs: 3000 }]),
});

export async function evalRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { project_id?: string } }>("/v1/evals", async (req) => {
    const projectId = req.query.project_id ?? "11111111-1111-1111-1111-111111111111";
    const res = await pgPool.query(
      `SELECT er.*, pv.version_number, pv.model AS prompt_model, p.slug AS prompt_slug, d.name AS dataset_name
       FROM eval_runs er
       LEFT JOIN prompt_versions pv ON pv.id = er.prompt_version_id
       LEFT JOIN prompts p ON p.id = pv.prompt_id
       LEFT JOIN datasets d ON d.id = er.dataset_id
       WHERE er.project_id = $1
       ORDER BY er.created_at DESC`,
      [projectId]
    );
    return { eval_runs: res.rows };
  });

  app.get<{ Params: { evalRunId: string } }>("/v1/evals/:evalRunId", async (req, reply) => {
    const runRes = await pgPool.query("SELECT * FROM eval_runs WHERE id = $1", [
      req.params.evalRunId,
    ]);
    if (runRes.rowCount === 0) return reply.status(404).send({ error: "Eval run not found" });

    const resultsRes = await pgPool.query(
      `SELECT r.*, di.input_data, di.expected_output
       FROM eval_results r
       JOIN dataset_items di ON di.id = r.dataset_item_id
       WHERE r.eval_run_id = $1
       ORDER BY r.created_at ASC`,
      [req.params.evalRunId]
    );

    return { eval_run: runRes.rows[0], results: resultsRes.rows };
  });

  // Side-by-side comparison of two eval runs (Prompt/Model A vs B)
  app.get<{ Querystring: { runA: string; runB: string } }>(
    "/v1/evals/compare",
    async (req, reply) => {
      const { runA, runB } = req.query;
      if (!runA || !runB) {
        return reply.status(400).send({ error: "Provide both runA and runB query params" });
      }

      const [runARes, runBRes, itemsRes] = await Promise.all([
        pgPool.query("SELECT * FROM eval_runs WHERE id = $1", [runA]),
        pgPool.query("SELECT * FROM eval_runs WHERE id = $1", [runB]),
        pgPool.query(
          `SELECT
             a.dataset_item_id,
             di.input_data,
             a.passed AS run_a_passed,
             b.passed AS run_b_passed,
             a.scores AS run_a_scores,
             b.scores AS run_b_scores,
             a.latency_ms AS run_a_latency_ms,
             b.latency_ms AS run_b_latency_ms,
             a.actual_output AS run_a_output,
             b.actual_output AS run_b_output
           FROM eval_results a
           JOIN eval_results b ON a.dataset_item_id = b.dataset_item_id
           JOIN dataset_items di ON di.id = a.dataset_item_id
           WHERE a.eval_run_id = $1 AND b.eval_run_id = $2`,
          [runA, runB]
        ),
      ]);

      if (runARes.rowCount === 0 || runBRes.rowCount === 0) {
        return reply.status(404).send({ error: "One or both eval runs not found" });
      }

      const rows = itemsRes.rows;
      const regressions = rows.filter((r) => r.run_a_passed && !r.run_b_passed);
      const improvements = rows.filter((r) => !r.run_a_passed && r.run_b_passed);

      return {
        run_a: runARes.rows[0],
        run_b: runBRes.rows[0],
        summary: {
          shared_items: rows.length,
          regressions_count: regressions.length,
          improvements_count: improvements.length,
          pass_rate_delta: Number(
            (
              (runBRes.rows[0].summary_metrics?.pass_rate ?? 0) -
              (runARes.rows[0].summary_metrics?.pass_rate ?? 0)
            ).toFixed(4)
          ),
        },
        comparisons: rows,
      };
    }
  );

  app.post("/v1/evals/run", async (req, reply) => {
    const parsed = RunEvalSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });
    const d = parsed.data;

    const [verRes, itemsRes] = await Promise.all([
      pgPool.query("SELECT * FROM prompt_versions WHERE id = $1", [d.prompt_version_id]),
      pgPool.query("SELECT * FROM dataset_items WHERE dataset_id = $1", [d.dataset_id]),
    ]);

    if (verRes.rowCount === 0) return reply.status(404).send({ error: "Prompt version not found" });
    if (itemsRes.rowCount === 0) return reply.status(400).send({ error: "Dataset has no items" });

    const pv = verRes.rows[0];
    const items = itemsRes.rows;
    const targetModel = d.model_override ?? pv.model;

    const runInsert = await pgPool.query(
      `INSERT INTO eval_runs (project_id, dataset_id, prompt_version_id, name, model_override, evaluators, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'running')
       RETURNING *`,
      [
        d.project_id,
        d.dataset_id,
        d.prompt_version_id,
        d.name,
        d.model_override ?? null,
        JSON.stringify(d.evaluators),
      ]
    );
    const evalRun = runInsert.rows[0];

    let passedCount = 0;
    let totalLatency = 0;
    let totalCost = 0;
    const results: unknown[] = [];

    for (const item of items) {
      const inference = await runPromptInference({
        model: targetModel,
        systemPrompt: pv.system_prompt,
        userTemplate: pv.user_template,
        inputData: item.input_data ?? {},
        temperature: pv.hyperparams?.temperature ?? 0.2,
      });

      const evalOutcome = await evaluateOutput({
        evaluators: d.evaluators as EvalCriterion[],
        input: item.input_data,
        expectedOutput: item.expected_output,
        expectedTools: item.expected_tools,
        actualOutput: inference.outputText,
        latencyMs: inference.latencyMs,
      });

      if (evalOutcome.passed) passedCount++;
      totalLatency += inference.latencyMs;
      totalCost += inference.costUsd;

      const resRow = await pgPool.query(
        `INSERT INTO eval_results (eval_run_id, dataset_item_id, actual_output, scores, reasoning, latency_ms, cost_usd, passed)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          evalRun.id,
          item.id,
          JSON.stringify({ text: inference.outputText, mode: inference.mode }),
          JSON.stringify(evalOutcome.scores),
          evalOutcome.reasoning,
          inference.latencyMs,
          inference.costUsd,
          evalOutcome.passed,
        ]
      );
      results.push(resRow.rows[0]);
    }

    const summaryMetrics = {
      total_items: items.length,
      passed_items: passedCount,
      pass_rate: Number((passedCount / items.length).toFixed(4)),
      avg_latency_ms: Number((totalLatency / items.length).toFixed(2)),
      total_cost_usd: Number(totalCost.toFixed(8)),
      model_used: targetModel,
    };

    const updatedRun = await pgPool.query(
      `UPDATE eval_runs
       SET status = 'completed', summary_metrics = $1, completed_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [JSON.stringify(summaryMetrics), evalRun.id]
    );

    return reply.status(201).send({ eval_run: updatedRun.rows[0], results });
  });
}
