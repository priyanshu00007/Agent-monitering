import crypto from "crypto";
import { FastifyInstance } from "fastify";
import { config } from "../config";
import { pgPool, redis } from "../db/clients";
import { SpanEnvelope } from "../types/span";

const DEFAULT_PROJECT_ID = "11111111-1111-1111-1111-111111111111";

async function resolveOptionalProject(apiKey?: string): Promise<string> {
  if (!apiKey) return DEFAULT_PROJECT_ID;
  const keyHash = crypto.createHash("sha256").update(apiKey).digest("hex");
  const cached = await redis.get(`agentops:apikey:${keyHash}`);
  if (cached) return cached;

  const res = await pgPool.query<{ project_id: string }>(
    "SELECT project_id FROM api_keys WHERE key_hash = $1 AND is_active = TRUE",
    [keyHash]
  );
  if (res.rowCount && res.rows[0]) {
    await redis.setex(`agentops:apikey:${keyHash}`, 300, res.rows[0].project_id);
    return res.rows[0].project_id;
  }
  return DEFAULT_PROJECT_ID;
}

function pickUpstreamBase(headers: Record<string, unknown>, model: string): string {
  const explicit = headers["x-upstream-url"];
  if (typeof explicit === "string" && explicit.trim()) {
    return explicit.replace(/\/$/, "");
  }
  if (process.env.LLM_UPSTREAM_URL) {
    return process.env.LLM_UPSTREAM_URL.replace(/\/$/, "");
  }
  const auth = typeof headers["authorization"] === "string" ? headers["authorization"] : "";
  if (auth.includes("sk-") && /^(gpt-|o1|o3|o4)/i.test(model)) {
    return "https://api.openai.com/v1";
  }
  // Default to local Ollama OpenAI-compatible API
  return "http://127.0.0.1:11434/v1";
}

async function emitSpan(projectId: string, span: SpanEnvelope["span"]): Promise<void> {
  const envelope: SpanEnvelope = { project_id: projectId, span };
  await redis.xadd(config.spanStreamKey, "*", "data", JSON.stringify(envelope));
}

export async function proxyRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/proxy/models", async (req, reply) => {
    const upstream = pickUpstreamBase(req.headers, "");
    const headers: Record<string, string> = {};
    if (typeof req.headers.authorization === "string") {
      headers.Authorization = req.headers.authorization;
    }
    const res = await fetch(`${upstream}/models`, { headers });
    const data = await res.json();
    return reply.status(res.status).send(data);
  });

  app.post("/v1/proxy/chat/completions", async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, any>;
    const model = String(body.model ?? "llama3.2");
    const upstream = pickUpstreamBase(req.headers, model);
    const projectId = await resolveOptionalProject(
      typeof req.headers["x-agentops-key"] === "string"
        ? req.headers["x-agentops-key"]
        : undefined
    );

    const traceId =
      typeof req.headers["x-trace-id"] === "string"
        ? req.headers["x-trace-id"]
        : `tr_proxy_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const spanId = `sp_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
    const startIso = new Date().toISOString();
    const startPerf = performance.now();

    const forwardHeaders: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (typeof req.headers.authorization === "string") {
      forwardHeaders.Authorization = req.headers.authorization;
    } else if (config.openaiApiKey && upstream.includes("openai.com")) {
      forwardHeaders.Authorization = `Bearer ${config.openaiApiKey}`;
    }

    const isStream = Boolean(body.stream);
    const payloadToSend = isStream
      ? { ...body, stream_options: { include_usage: true, ...(body.stream_options ?? {}) } }
      : body;

    try {
      const upstreamRes = await fetch(`${upstream}/chat/completions`, {
        method: "POST",
        headers: forwardHeaders,
        body: JSON.stringify(payloadToSend),
      });

      if (!upstreamRes.ok) {
        const errText = await upstreamRes.text();
        await emitSpan(projectId, {
          span_id: spanId,
          trace_id: traceId,
          parent_span_id: null,
          session_id: null,
          user_id: null,
          name: `proxy.${model}`,
          span_type: "llm",
          status: "error",
          start_time: startIso,
          end_time: new Date().toISOString(),
          duration_ms: Number((performance.now() - startPerf).toFixed(2)),
          provider: upstream.includes("11434") ? "ollama" : "openai-compatible",
          model,
          prompt_tokens: 0,
          completion_tokens: 0,
          cached_tokens: 0,
          total_tokens: 0,
          cost_usd: null,
          retry_count: 0,
          error_type: `HTTP_${upstreamRes.status}`,
          error_message: errText.slice(0, 500),
          prompt_version_id: null,
          input: { messages: body.messages },
          output: {},
          attributes: { upstream },
        });
        return reply.status(upstreamRes.status).send(errText);
      }

      if (isStream && upstreamRes.body) {
        reply.raw.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "Access-Control-Allow-Origin": "*",
        });

        const decoder = new TextDecoder();
        let assembledText = "";
        let promptTokens = 0;
        let completionTokens = 0;
        let buffer = "";

        for await (const chunk of upstreamRes.body as AsyncIterable<Uint8Array>) {
          reply.raw.write(chunk);
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:") || trimmed === "data: [DONE]") continue;
            try {
              const evt = JSON.parse(trimmed.slice(5));
              const delta = evt.choices?.[0]?.delta?.content;
              if (typeof delta === "string") assembledText += delta;
              if (evt.usage) {
                promptTokens = evt.usage.prompt_tokens ?? promptTokens;
                completionTokens = evt.usage.completion_tokens ?? completionTokens;
              }
            } catch {
              // ignore partial chunk
            }
          }
        }
        reply.raw.end();

        await emitSpan(projectId, {
          span_id: spanId,
          trace_id: traceId,
          parent_span_id: null,
          session_id: null,
          user_id: null,
          name: `proxy.${model}`,
          span_type: "llm",
          status: "ok",
          start_time: startIso,
          end_time: new Date().toISOString(),
          duration_ms: Number((performance.now() - startPerf).toFixed(2)),
          provider: upstream.includes("11434") ? "ollama" : "openai-compatible",
          model,
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          cached_tokens: 0,
          total_tokens: promptTokens + completionTokens,
          cost_usd: null,
          retry_count: 0,
          error_type: null,
          error_message: null,
          prompt_version_id: null,
          input: { messages: body.messages, temperature: body.temperature },
          output: { content: assembledText },
          attributes: { upstream, stream: true },
        });
        return reply;
      }

      const data = (await upstreamRes.json()) as Record<string, any>;
      const usage = data.usage ?? {};
      const promptTokens = usage.prompt_tokens ?? 0;
      const completionTokens = usage.completion_tokens ?? 0;
      const cachedTokens = usage.prompt_tokens_details?.cached_tokens ?? 0;

      await emitSpan(projectId, {
        span_id: spanId,
        trace_id: traceId,
        parent_span_id: null,
        session_id: null,
        user_id: null,
        name: `proxy.${model}`,
        span_type: "llm",
        status: "ok",
        start_time: startIso,
        end_time: new Date().toISOString(),
        duration_ms: Number((performance.now() - startPerf).toFixed(2)),
        provider: upstream.includes("11434") ? "ollama" : "openai-compatible",
        model: data.model ?? model,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        cached_tokens: cachedTokens,
        total_tokens: usage.total_tokens ?? promptTokens + completionTokens,
        cost_usd: null,
        retry_count: 0,
        error_type: null,
        error_message: null,
        prompt_version_id: null,
        input: { messages: body.messages, temperature: body.temperature },
        output: data.choices?.[0]?.message ?? data,
        attributes: { upstream, stream: false },
      });

      return reply.send(data);
    } catch (err) {
      await emitSpan(projectId, {
        span_id: spanId,
        trace_id: traceId,
        parent_span_id: null,
        session_id: null,
        user_id: null,
        name: `proxy.${model}`,
        span_type: "llm",
        status: "error",
        start_time: startIso,
        end_time: new Date().toISOString(),
        duration_ms: Number((performance.now() - startPerf).toFixed(2)),
        provider: upstream.includes("11434") ? "ollama" : "openai-compatible",
        model,
        prompt_tokens: 0,
        completion_tokens: 0,
        cached_tokens: 0,
        total_tokens: 0,
        cost_usd: null,
        retry_count: 0,
        error_type: err instanceof Error ? err.name : "ProxyError",
        error_message: err instanceof Error ? err.message : String(err),
        prompt_version_id: null,
        input: { messages: body.messages },
        output: {},
        attributes: { upstream },
      });
      return reply.status(502).send({ error: String(err) });
    }
  });
}
