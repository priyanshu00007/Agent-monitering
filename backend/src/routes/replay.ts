import crypto from "crypto";
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { chClient } from "../db/clients";
import { runPromptInference } from "../services/llmRunner";

const ReplayRequestSchema = z.object({
  span_id: z.string().optional(),
  override_model: z.string().optional(),
  override_system_prompt: z.string().optional(),
  mock_tools: z.boolean().default(true),
});

export async function replayRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Params: { traceId: string } }>(
    "/v1/traces/:traceId/replay",
    async (req, reply) => {
      const parsed = ReplayRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

      const { traceId } = req.params;
      const opts = parsed.data;

      const spansRes = await chClient.query({
        query: "SELECT * FROM agentops.spans WHERE trace_id = {trace_id:String} ORDER BY start_time ASC",
        query_params: { trace_id: traceId },
        format: "JSONEachRow",
      });
      const spans = (await spansRes.json()) as Array<Record<string, any>>;
      if (spans.length === 0) {
        return reply.status(404).send({ error: `Trace ${traceId} not found` });
      }

      const targetSpan =
        (opts.span_id ? spans.find((s) => s.span_id === opts.span_id) : null) ??
        spans.find((s) => s.span_type === "llm") ??
        spans[0];

      const mockedTools = opts.mock_tools
        ? spans
            .filter((s) => s.span_type === "tool")
            .map((t) => ({
              tool_name: t.name,
              recorded_input: t.input_json,
              mocked_output: t.output_json,
            }))
        : [];

      let parsedInput: Record<string, unknown> = {};
      try {
        parsedInput = JSON.parse(targetSpan.input_json || "{}");
      } catch {
        parsedInput = { raw: targetSpan.input_json };
      }

      const model = opts.override_model ?? targetSpan.model ?? "gpt-4o";
      const systemPrompt =
        opts.override_system_prompt ??
        "Replaying production agent trace with deterministic tool mocks.";

      const inference = await runPromptInference({
        model,
        systemPrompt,
        inputData: { ...parsedInput, mocked_tools: mockedTools },
      });

      const replayTraceId = `tr_replay_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
      const replaySpanId = `sp_replay_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
      const now = new Date();
      const end = new Date(now.getTime() + inference.latencyMs);

      await chClient.insert({
        table: "agentops.spans",
        format: "JSONEachRow",
        values: [
          {
            span_id: replaySpanId,
            trace_id: replayTraceId,
            parent_span_id: null,
            project_id: targetSpan.project_id,
            session_id: targetSpan.session_id,
            user_id: targetSpan.user_id,
            name: `replay:${targetSpan.name}`,
            span_type: targetSpan.span_type,
            status: "ok",
            start_time: now.toISOString(),
            end_time: end.toISOString(),
            duration_ms: inference.latencyMs,
            provider: targetSpan.provider ?? "openai",
            model: inference.model,
            prompt_tokens: inference.promptTokens,
            completion_tokens: inference.completionTokens,
            cached_tokens: 0,
            total_tokens: inference.promptTokens + inference.completionTokens,
            cost_usd: inference.costUsd,
            retry_count: 0,
            error_type: null,
            error_message: null,
            prompt_version_id: null,
            input_json: JSON.stringify({
              original_input: parsedInput,
              override_system_prompt: opts.override_system_prompt ?? null,
              mocked_tools_count: mockedTools.length,
            }),
            output_json: JSON.stringify({ replayed_output: inference.outputText }),
            attributes_json: JSON.stringify({
              replayed_from_trace_id: traceId,
              replayed_from_span_id: targetSpan.span_id,
              mock_tools: opts.mock_tools,
              runner_mode: inference.mode,
            }),
          },
        ],
      });

      return {
        replay_trace_id: replayTraceId,
        original_trace_id: traceId,
        target_span_id: targetSpan.span_id,
        model_used: inference.model,
        mocked_tools: mockedTools,
        original_output: targetSpan.output_json,
        replayed_output: inference.outputText,
        latency_ms: inference.latencyMs,
        cost_usd: inference.costUsd,
      };
    }
  );
}
