import { z } from "zod";

export const SpanTypeSchema = z.enum([
  "agent",
  "llm",
  "tool",
  "retriever",
  "guardrail",
  "workflow",
]);

export const SpanStatusSchema = z.enum([
  "ok",
  "error",
  "retry",
  "loop_detected",
]);

export const SpanIngestSchema = z.object({
  span_id: z.string().min(1),
  trace_id: z.string().min(1),
  parent_span_id: z.string().nullable().optional(),
  session_id: z.string().nullable().optional(),
  user_id: z.string().nullable().optional(),

  name: z.string().min(1),
  span_type: SpanTypeSchema.default("agent"),
  status: SpanStatusSchema.default("ok"),

  start_time: z.string().datetime({ offset: true }),
  end_time: z.string().datetime({ offset: true }),
  duration_ms: z.number().nonnegative().nullable().optional(),

  provider: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  prompt_tokens: z.number().int().nonnegative().default(0),
  completion_tokens: z.number().int().nonnegative().default(0),
  cached_tokens: z.number().int().nonnegative().default(0),
  total_tokens: z.number().int().nonnegative().default(0),
  cost_usd: z.number().nonnegative().nullable().optional(),

  retry_count: z.number().int().nonnegative().default(0),
  error_type: z.string().nullable().optional(),
  error_message: z.string().nullable().optional(),
  prompt_version_id: z.string().uuid().nullable().optional(),

  input: z.unknown().default({}),
  output: z.unknown().default({}),
  attributes: z.record(z.unknown()).default({}),
});

export const SpanBatchRequestSchema = z.object({
  spans: z.array(SpanIngestSchema),
});

export type SpanIngest = z.infer<typeof SpanIngestSchema>;
export type SpanBatchRequest = z.infer<typeof SpanBatchRequestSchema>;

export interface SpanEnvelope {
  project_id: string;
  span: SpanIngest;
}
