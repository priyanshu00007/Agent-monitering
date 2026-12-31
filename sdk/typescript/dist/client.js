"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentOpsClient = void 0;
const node_async_hooks_1 = require("node:async_hooks");
const node_crypto_1 = __importDefault(require("node:crypto"));
class AgentOpsClient {
    apiKey;
    endpoint;
    maxBatchSize;
    debug;
    als = new node_async_hooks_1.AsyncLocalStorage();
    queue = [];
    flushTimer = null;
    activeFlush = null;
    constructor(config) {
        this.apiKey = config.apiKey;
        this.endpoint = (config.endpoint ?? "http://127.0.0.1:4000").replace(/\/$/, "");
        this.maxBatchSize = config.maxBatchSize ?? 25;
        this.debug = config.debug ?? false;
        const intervalMs = config.flushIntervalMs ?? 1000;
        this.flushTimer = setInterval(() => {
            void this.flush();
        }, intervalMs);
        this.flushTimer.unref();
    }
    get currentContext() {
        return this.als.getStore();
    }
    async observe(options, fn) {
        const parent = this.als.getStore();
        const traceId = parent?.traceId ?? `tr_${node_crypto_1.default.randomUUID().replace(/-/g, "").slice(0, 16)}`;
        const parentSpanId = parent?.spanId ?? null;
        const spanId = `sp_${node_crypto_1.default.randomUUID().replace(/-/g, "").slice(0, 16)}`;
        const sessionId = options.sessionId ?? parent?.sessionId ?? null;
        const userId = options.userId ?? parent?.userId ?? null;
        const startIso = new Date().toISOString();
        const startPerf = performance.now();
        let inputData = options.input ?? {};
        let outputData = {};
        let hasExplicitOutput = false;
        let status = "ok";
        let retryCount = 0;
        let errorType = null;
        let errorMessage = null;
        let model = options.model ?? null;
        let provider = options.provider ?? null;
        const attributes = { ...(options.attributes ?? {}) };
        const usage = {
            promptTokens: 0,
            completionTokens: 0,
            cachedTokens: 0,
            totalTokens: 0,
            costUsd: null,
        };
        const handle = {
            traceId,
            spanId,
            setInput(input) {
                inputData = input;
            },
            setOutput(output) {
                outputData = output;
                hasExplicitOutput = true;
            },
            setUsage(u) {
                if (u.promptTokens !== undefined)
                    usage.promptTokens = u.promptTokens;
                if (u.completionTokens !== undefined)
                    usage.completionTokens = u.completionTokens;
                if (u.cachedTokens !== undefined)
                    usage.cachedTokens = u.cachedTokens;
                usage.totalTokens = u.totalTokens ?? usage.promptTokens + usage.completionTokens;
                if (u.costUsd !== undefined)
                    usage.costUsd = u.costUsd;
            },
            setModel(m, p) {
                model = m;
                if (p)
                    provider = p;
            },
            setAttribute(key, value) {
                attributes[key] = value;
            },
            recordRetry() {
                retryCount += 1;
            },
            markStatus(s) {
                status = s;
            },
        };
        const nextCtx = { traceId, spanId, sessionId, userId };
        try {
            const result = await this.als.run(nextCtx, () => fn(handle));
            if (!hasExplicitOutput && result !== undefined) {
                outputData = result;
            }
            if (retryCount > 0 && status === "ok") {
                status = "retry";
            }
            return result;
        }
        catch (err) {
            status = "error";
            if (err instanceof Error) {
                errorType = err.name;
                errorMessage = err.message;
            }
            else {
                errorType = "UnknownError";
                errorMessage = String(err);
            }
            throw err;
        }
        finally {
            const endIso = new Date().toISOString();
            const durationMs = Number((performance.now() - startPerf).toFixed(3));
            this.enqueue({
                span_id: spanId,
                trace_id: traceId,
                parent_span_id: parentSpanId,
                session_id: sessionId,
                user_id: userId,
                name: options.name,
                span_type: options.spanType ?? "agent",
                status,
                start_time: startIso,
                end_time: endIso,
                duration_ms: durationMs,
                provider,
                model,
                prompt_tokens: usage.promptTokens,
                completion_tokens: usage.completionTokens,
                cached_tokens: usage.cachedTokens,
                total_tokens: usage.totalTokens || usage.promptTokens + usage.completionTokens,
                cost_usd: usage.costUsd,
                retry_count: retryCount,
                error_type: errorType,
                error_message: errorMessage,
                prompt_version_id: options.promptVersionId ?? null,
                input: inputData,
                output: outputData,
                attributes,
            });
        }
    }
    async withRetry(options, fn) {
        const maxRetries = options.maxRetries ?? 2;
        const backoffMs = options.backoffMs ?? 150;
        return this.observe(options, async (span) => {
            let lastError;
            for (let attempt = 0; attempt <= maxRetries; attempt++) {
                try {
                    if (attempt > 0) {
                        span.recordRetry();
                        await new Promise((r) => setTimeout(r, backoffMs * attempt));
                    }
                    return await fn(attempt, span);
                }
                catch (err) {
                    lastError = err;
                    span.setAttribute(`attempt_${attempt}_error`, err instanceof Error ? err.message : String(err));
                }
            }
            throw lastError;
        });
    }
    wrapOpenAI(client, provider = "openai") {
        const completions = client?.chat?.completions;
        if (!completions || typeof completions.create !== "function") {
            return client;
        }
        const originalCreate = completions.create.bind(completions);
        const sdk = this;
        completions.create = async function wrappedCreate(params, ...rest) {
            const model = String(params?.model ?? "unknown");
            return sdk.observe({
                name: `llm.${model}`,
                spanType: "llm",
                provider,
                model,
                input: {
                    messages: params?.messages,
                    temperature: params?.temperature,
                    tools: params?.tools,
                },
            }, async (span) => {
                const response = await originalCreate(params, ...rest);
                if (response?.usage) {
                    span.setUsage({
                        promptTokens: response.usage.prompt_tokens ?? 0,
                        completionTokens: response.usage.completion_tokens ?? 0,
                        cachedTokens: response.usage.prompt_tokens_details?.cached_tokens ?? 0,
                        totalTokens: response.usage.total_tokens ?? 0,
                    });
                }
                span.setOutput(response?.choices?.[0]?.message ?? response);
                return response;
            });
        };
        return client;
    }
    enqueue(span) {
        this.queue.push(span);
        if (this.queue.length >= this.maxBatchSize) {
            void this.flush();
        }
    }
    async flush() {
        if (this.activeFlush) {
            await this.activeFlush;
        }
        if (this.queue.length === 0)
            return;
        this.activeFlush = this.drainQueue();
        try {
            await this.activeFlush;
        }
        finally {
            this.activeFlush = null;
        }
    }
    async drainQueue() {
        while (this.queue.length > 0) {
            const batch = this.queue.splice(0, this.maxBatchSize);
            try {
                const res = await fetch(`${this.endpoint}/v1/spans/batch`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-API-Key": this.apiKey,
                    },
                    body: JSON.stringify({ spans: batch }),
                });
                if (!res.ok) {
                    const text = await res.text();
                    if (this.debug) {
                        console.error(`[AgentOps SDK] Flush failed (${res.status}): ${text}`);
                    }
                    if (res.status >= 500) {
                        this.queue.unshift(...batch);
                        break;
                    }
                }
                else if (this.debug) {
                    console.log(`[AgentOps SDK] Flushed ${batch.length} spans`);
                }
            }
            catch (err) {
                if (this.debug) {
                    console.error("[AgentOps SDK] Network error during flush:", err);
                }
                this.queue.unshift(...batch);
                break;
            }
        }
    }
    async shutdown() {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
            this.flushTimer = null;
        }
        await this.flush();
    }
}
exports.AgentOpsClient = AgentOpsClient;
