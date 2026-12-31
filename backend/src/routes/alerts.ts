import { FastifyInstance } from "fastify";
import { z } from "zod";
import { chClient, pgPool } from "../db/clients";

const CreateAlertSchema = z.object({
  project_id: z.string().uuid().default("11111111-1111-1111-1111-111111111111"),
  name: z.string().min(1),
  metric: z.enum(["error_rate", "p95_latency_ms", "loop_detected", "hourly_cost_usd"]),
  threshold: z.number(),
  webhook_url: z.string().url().optional(),
});

export async function alertRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { project_id?: string } }>("/v1/alerts/rules", async (req) => {
    const projectId = req.query.project_id ?? "11111111-1111-1111-1111-111111111111";
    const res = await pgPool.query(
      "SELECT * FROM alert_rules WHERE project_id = $1 ORDER BY created_at DESC",
      [projectId]
    );
    return { rules: res.rows };
  });

  app.post("/v1/alerts/rules", async (req, reply) => {
    const parsed = CreateAlertSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });
    const d = parsed.data;

    const res = await pgPool.query(
      `INSERT INTO alert_rules (project_id, name, metric, threshold, webhook_url)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [d.project_id, d.name, d.metric, d.threshold, d.webhook_url ?? null]
    );
    return reply.status(201).send({ rule: res.rows[0] });
  });

  app.post<{ Querystring: { project_id?: string } }>("/v1/alerts/evaluate", async (req) => {
    const projectId = req.query.project_id ?? "11111111-1111-1111-1111-111111111111";

    const [rulesRes, metricsRes] = await Promise.all([
      pgPool.query("SELECT * FROM alert_rules WHERE project_id = $1 AND is_active = TRUE", [
        projectId,
      ]),
      chClient.query({
        query: `
          SELECT
            count() AS total_spans,
            countIf(status = 'error') AS error_spans,
            countIf(status = 'loop_detected') AS loop_incidents,
            quantile(0.95)(duration_ms) AS p95_latency_ms,
            sum(cost_usd) AS hourly_cost_usd
          FROM agentops.spans
          WHERE project_id = {project_id:String}
            AND start_time >= now() - INTERVAL 1 HOUR
        `,
        query_params: { project_id: projectId },
        format: "JSONEachRow",
      }),
    ]);

    const m = ((await metricsRes.json()) as any[])[0] ?? {};
    const totalSpans = Number(m.total_spans ?? 0);
    const currentValues: Record<string, number> = {
      error_rate: totalSpans > 0 ? Number(m.error_spans ?? 0) / totalSpans : 0,
      p95_latency_ms: Number(m.p95_latency_ms ?? 0),
      loop_detected: Number(m.loop_incidents ?? 0),
      hourly_cost_usd: Number(m.hourly_cost_usd ?? 0),
    };

    const triggered: Array<Record<string, unknown>> = [];
    for (const rule of rulesRes.rows) {
      const actual = currentValues[rule.metric] ?? 0;
      if (actual >= rule.threshold) {
        const alertPayload = {
          rule_id: rule.id,
          rule_name: rule.name,
          metric: rule.metric,
          threshold: rule.threshold,
          actual_value: actual,
          triggered_at: new Date().toISOString(),
        };
        triggered.push(alertPayload);

        if (rule.webhook_url) {
          void fetch(rule.webhook_url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(alertPayload),
          }).catch(() => {});
        }
      }
    }

    return { current_metrics: currentValues, triggered_alerts: triggered };
  });
}
