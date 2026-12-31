export type SpanType = "agent" | "llm" | "tool" | "retriever" | "guardrail" | "workflow";
export type SpanStatus = "ok" | "error" | "retry" | "loop_detected";
export interface AgentOpsConfig {
    apiKey: string;
    endpoint?: string;
    flushIntervalMs?: number;
    maxBatchSize?: number;
    debug?: boolean;
}
export interface TokenUsage {
    promptTokens?: number;
    completionTokens?: number;
    cachedTokens?: number;
    totalTokens?: number;
    costUsd?: number;
}
export interface ObserveOptions {
    name: string;
    spanType?: SpanType;
    sessionId?: string;
    userId?: string;
    provider?: string;
    model?: string;
    promptVersionId?: string;
    input?: unknown;
    attributes?: Record<string, unknown>;
}
export interface SpanPayload {
    span_id: string;
    trace_id: string;
    parent_span_id: string | null;
    session_id: string | null;
    user_id: string | null;
    name: string;
    span_type: SpanType;
    status: SpanStatus;
    start_time: string;
    end_time: string;
    duration_ms: number;
    provider: string | null;
    model: string | null;
    prompt_tokens: number;
    completion_tokens: number;
    cached_tokens: number;
    total_tokens: number;
    cost_usd: number | null;
    retry_count: number;
    error_type: string | null;
    error_message: string | null;
    prompt_version_id: string | null;
    input: unknown;
    output: unknown;
    attributes: Record<string, unknown>;
}
export interface SpanHandle {
    readonly traceId: string;
    readonly spanId: string;
    setInput(input: unknown): void;
    setOutput(output: unknown): void;
    setUsage(usage: TokenUsage): void;
    setModel(model: string, provider?: string): void;
    setAttribute(key: string, value: unknown): void;
    recordRetry(): void;
    markStatus(status: SpanStatus): void;
}
