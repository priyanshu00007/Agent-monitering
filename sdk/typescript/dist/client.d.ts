import { AgentOpsConfig, ObserveOptions, SpanHandle } from "./types";
interface TraceContext {
    traceId: string;
    spanId: string;
    sessionId: string | null;
    userId: string | null;
}
export declare class AgentOpsClient {
    private readonly apiKey;
    private readonly endpoint;
    private readonly maxBatchSize;
    private readonly debug;
    private readonly als;
    private queue;
    private flushTimer;
    private activeFlush;
    constructor(config: AgentOpsConfig);
    get currentContext(): TraceContext | undefined;
    observe<T>(options: ObserveOptions, fn: (span: SpanHandle) => Promise<T> | T): Promise<T>;
    withRetry<T>(options: ObserveOptions & {
        maxRetries?: number;
        backoffMs?: number;
    }, fn: (attempt: number, span: SpanHandle) => Promise<T>): Promise<T>;
    wrapOpenAI<T extends {
        chat?: {
            completions?: {
                create?: (...args: any[]) => Promise<any>;
            };
        };
    }>(client: T, provider?: string): T;
    private enqueue;
    flush(): Promise<void>;
    private drainQueue;
    shutdown(): Promise<void>;
}
export {};
