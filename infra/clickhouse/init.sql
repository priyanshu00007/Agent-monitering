CREATE DATABASE IF NOT EXISTS agentops;

CREATE TABLE IF NOT EXISTS agentops.spans
(
    span_id           String,
    trace_id          String,
    parent_span_id    Nullable(String),
    project_id        UUID,
    session_id        Nullable(String),
    user_id           Nullable(String),

    name              String,
    span_type         LowCardinality(String), -- 'agent', 'llm', 'tool', 'retriever', 'guardrail', 'workflow'
    status            LowCardinality(String), -- 'ok', 'error', 'retry', 'loop_detected'

    start_time        DateTime64(6, 'UTC'),
    end_time          DateTime64(6, 'UTC'),
    duration_ms       Float64,

    provider          LowCardinality(Nullable(String)),
    model             LowCardinality(Nullable(String)),
    prompt_tokens     UInt32 DEFAULT 0,
    completion_tokens UInt32 DEFAULT 0,
    cached_tokens     UInt32 DEFAULT 0,
    total_tokens      UInt32 DEFAULT 0,
    cost_usd          Float64 DEFAULT 0.0,

    retry_count       UInt16 DEFAULT 0,
    error_type        Nullable(String),
    error_message     Nullable(String),
    prompt_version_id Nullable(UUID),

    input_json        String,
    output_json       String,
    attributes_json   String,

    ingested_at       DateTime64(3, 'UTC') DEFAULT now64(3),

    INDEX idx_trace_id trace_id TYPE bloom_filter GRANULARITY 4,
    INDEX idx_status status TYPE set(10) GRANULARITY 4,
    INDEX idx_model model TYPE set(100) GRANULARITY 4
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(start_time)
ORDER BY (project_id, start_time, trace_id, span_id);

CREATE TABLE IF NOT EXISTS agentops.guardrail_events
(
    event_id    UUID DEFAULT generateUUIDv4(),
    project_id  UUID,
    trace_id    String,
    span_id     String,
    rule_type   LowCardinality(String),
    severity    LowCardinality(String),
    details     String,
    created_at  DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (project_id, created_at, trace_id);
