"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpanBatchRequestSchema = exports.SpanIngestSchema = exports.SpanStatusSchema = exports.SpanTypeSchema = void 0;
const zod_1 = require("zod");
exports.SpanTypeSchema = zod_1.z.enum([
    "agent",
    "llm",
    "tool",
    "retriever",
    "guardrail",
    "workflow",
]);
exports.SpanStatusSchema = zod_1.z.enum([
    "ok",
    "error",
    "retry",
    "loop_detected",
]);
exports.SpanIngestSchema = zod_1.z.object({
    span_id: zod_1.z.string().min(1),
    trace_id: zod_1.z.string().min(1),
    parent_span_id: zod_1.z.string().nullable().optional(),
    session_id: zod_1.z.string().nullable().optional(),
    user_id: zod_1.z.string().nullable().optional(),
    name: zod_1.z.string().min(1),
    span_type: exports.SpanTypeSchema.default("agent"),
    status: exports.SpanStatusSchema.default("ok"),
    start_time: zod_1.z.string().datetime({ offset: true }),
    end_time: zod_1.z.string().datetime({ offset: true }),
    duration_ms: zod_1.z.number().nonnegative().nullable().optional(),
    provider: zod_1.z.string().nullable().optional(),
    model: zod_1.z.string().nullable().optional(),
    prompt_tokens: zod_1.z.number().int().nonnegative().default(0),
    completion_tokens: zod_1.z.number().int().nonnegative().default(0),
    cached_tokens: zod_1.z.number().int().nonnegative().default(0),
    total_tokens: zod_1.z.number().int().nonnegative().default(0),
    cost_usd: zod_1.z.number().nonnegative().nullable().optional(),
    retry_count: zod_1.z.number().int().nonnegative().default(0),
    error_type: zod_1.z.string().nullable().optional(),
    error_message: zod_1.z.string().nullable().optional(),
    prompt_version_id: zod_1.z.string().uuid().nullable().optional(),
    input: zod_1.z.unknown().default({}),
    output: zod_1.z.unknown().default({}),
    attributes: zod_1.z.record(zod_1.z.unknown()).default({}),
});
exports.SpanBatchRequestSchema = zod_1.z.object({
    spans: zod_1.z.array(exports.SpanIngestSchema),
});
