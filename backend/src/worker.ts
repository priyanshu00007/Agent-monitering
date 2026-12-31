import crypto from "crypto";
import { config } from "./config";
import { chClient, closeClients, redis } from "./db/clients";
import { detectPromptInjection } from "./services/guardrails";
import { scrubPii } from "./services/pii";
import { calculateCostUsd } from "./services/pricing";
import { SpanEnvelope } from "./types/span";

export const LIVE_PUBSUB_CHANNEL = "agentops:pubsub:live";

async function detectAgentLoop(
  traceId: string,
  spanName: string,
  spanType: string
): Promise<boolean> {
  if (spanType !== "tool") return false;
  const key = `agentops:loop:${traceId}:${spanName}`;
  const count = await redis.incr(key);
  await redis.expire(key, 600);
  return count >= 4;
}

function fieldsToRecord(fields: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < fields.length; i += 2) {
    out[fields[i]] = fields[i + 1];
  }
  return out;
}

async function processMessages(messages: Array<[string, string[]]>): Promise<void> {
  const spanRows: Record<string, unknown>[] = [];
  const guardrailRows: Record<string, unknown>[] = [];
  const liveEvents: Record<string, unknown>[] = [];

  for (const [, rawFields] of messages) {
    const record = fieldsToRecord(rawFields);
    if (!record.data) continue;

    const envelope = JSON.parse(record.data) as SpanEnvelope;
    const { project_id: projectId, span: s } = envelope;

    const startMs = Date.parse(s.start_time);
    const endMs = Date.parse(s.end_time);
    const durationMs =
      s.duration_ms !== undefined && s.duration_ms !== null
        ? s.duration_ms
        : Math.max(0, endMs - startMs);

    const promptTokens = s.prompt_tokens ?? 0;
    const completionTokens = s.completion_tokens ?? 0;
    const cachedTokens = s.cached_tokens ?? 0;
    const totalTokens = s.total_tokens || promptTokens + completionTokens;

    const costUsd =
      s.cost_usd !== undefined && s.cost_usd !== null
        ? s.cost_usd
        : calculateCostUsd(s.model, promptTokens, completionTokens, cachedTokens);

    const inputScrubbed = config.enablePiiRedaction
      ? scrubPii(s.input)
      : { json: JSON.stringify(s.input ?? {}), redacted: false };
    const outputScrubbed = config.enablePiiRedaction
      ? scrubPii(s.output)
      : { json: JSON.stringify(s.output ?? {}), redacted: false };

    if (inputScrubbed.redacted || outputScrubbed.redacted) {
      guardrailRows.push({
        event_id: crypto.randomUUID(),
        project_id: projectId,
        trace_id: s.trace_id,
        span_id: s.span_id,
        rule_type: "pii_redacted",
        severity: "warning",
        details: "Sensitive PII redacted from span payload",
      });
    }

    const injectionMatch = detectPromptInjection(s.input);
    if (injectionMatch) {
      guardrailRows.push({
        event_id: crypto.randomUUID(),
        project_id: projectId,
        trace_id: s.trace_id,
        span_id: s.span_id,
        rule_type: "prompt_injection",
        severity: "critical",
        details: `Prompt injection signature detected: ${injectionMatch}`,
      });
    }

    let status = s.status;
    const isLoop = await detectAgentLoop(s.trace_id, s.name, s.span_type);
    if (isLoop) {
      status = "loop_detected";
      guardrailRows.push({
        event_id: crypto.randomUUID(),
        project_id: projectId,
        trace_id: s.trace_id,
        span_id: s.span_id,
        rule_type: "loop_detected",
        severity: "critical",
        details: `Repeated tool call '${s.name}' >= 4 times in trace`,
      });
    }

    spanRows.push({
      span_id: s.span_id,
      trace_id: s.trace_id,
      parent_span_id: s.parent_span_id ?? null,
      project_id: projectId,
      session_id: s.session_id ?? null,
      user_id: s.user_id ?? null,
      name: s.name,
      span_type: s.span_type,
      status,
      start_time: s.start_time,
      end_time: s.end_time,
      duration_ms: durationMs,
      provider: s.provider ?? null,
      model: s.model ?? null,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      cached_tokens: cachedTokens,
      total_tokens: totalTokens,
      cost_usd: costUsd,
      retry_count: s.retry_count ?? 0,
      error_type: s.error_type ?? null,
      error_message: s.error_message ?? null,
      prompt_version_id: s.prompt_version_id ?? null,
      input_json: inputScrubbed.json,
      output_json: outputScrubbed.json,
      attributes_json: JSON.stringify(s.attributes ?? {}),
    });

    liveEvents.push({
      trace_id: s.trace_id,
      span_id: s.span_id,
      name: s.name,
      span_type: s.span_type,
      status,
      model: s.model ?? null,
      duration_ms: durationMs,
      cost_usd: costUsd,
      injection_detected: Boolean(injectionMatch),
      timestamp: new Date().toISOString(),
    });
  }

  if (spanRows.length > 0) {
    await chClient.insert({
      table: "agentops.spans",
      values: spanRows,
      format: "JSONEachRow",
    });
  }

  if (guardrailRows.length > 0) {
    await chClient.insert({
      table: "agentops.guardrail_events",
      values: guardrailRows,
      format: "JSONEachRow",
    });
  }

  for (const evt of liveEvents) {
    await redis.publish(LIVE_PUBSUB_CHANNEL, JSON.stringify(evt));
  }
}

async function runWorker(): Promise<void> {
  try {
    await redis.xgroup(
      "CREATE",
      config.spanStreamKey,
      config.spanConsumerGroup,
      "0",
      "MKSTREAM"
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("BUSYGROUP")) throw err;
  }

  console.log("⚡ AgentOps TypeScript Stream Worker started...");

  let shuttingDown = false;
  process.on("SIGINT", () => {
    shuttingDown = true;
  });
  process.on("SIGTERM", () => {
    shuttingDown = true;
  });

  while (!shuttingDown) {
    try {
      const response = (await redis.xreadgroup(
        "GROUP",
        config.spanConsumerGroup,
        "worker-1",
        "COUNT",
        100,
        "BLOCK",
        1000,
        "STREAMS",
        config.spanStreamKey,
        ">"
      )) as Array<[string, Array<[string, string[]]>]> | null;

      if (!response) continue;

      for (const [, messages] of response) {
        if (messages.length === 0) continue;
        await processMessages(messages);
        const msgIds = messages.map(([id]) => id);
        await redis.xack(config.spanStreamKey, config.spanConsumerGroup, ...msgIds);
      }
    } catch (err) {
      console.error("Worker error:", err);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  await closeClients();
}

runWorker().catch((err) => {
  console.error(err);
  process.exit(1);
});
