import crypto from "crypto";
import { FastifyInstance } from "fastify";
import { config } from "../config";
import { pgPool, redis } from "../db/clients";
import { SpanBatchRequestSchema, SpanEnvelope } from "../types/span";

async function resolveProjectId(apiKey: string): Promise<string | null> {
  const keyHash = crypto.createHash("sha256").update(apiKey).digest("hex");
  const cacheKey = `agentops:apikey:${keyHash}`;

  const cached = await redis.get(cacheKey);
  if (cached) return cached;

  const res = await pgPool.query<{ project_id: string }>(
    "SELECT project_id FROM api_keys WHERE key_hash = $1 AND is_active = TRUE",
    [keyHash]
  );

  if (res.rowCount === 0) return null;

  const projectId = res.rows[0].project_id;
  await redis.setex(cacheKey, 300, projectId);
  return projectId;
}

export async function ingestRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/spans/batch", async (request, reply) => {
    const apiKeyHeader = request.headers["x-api-key"];
    const apiKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : apiKeyHeader;

    if (!apiKey) {
      return reply.status(401).send({ error: "Missing X-API-Key header" });
    }

    const projectId = await resolveProjectId(apiKey);
    if (!projectId) {
      return reply.status(401).send({ error: "Invalid API Key" });
    }

    const parsed = SpanBatchRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid span payload",
        details: parsed.error.flatten(),
      });
    }

    const { spans } = parsed.data;
    if (spans.length === 0) {
      return reply.status(202).send({ accepted: 0, project_id: projectId });
    }

    const pipeline = redis.pipeline();
    for (const span of spans) {
      const envelope: SpanEnvelope = { project_id: projectId, span };
      pipeline.xadd(config.spanStreamKey, "*", "data", JSON.stringify(envelope));
    }
    await pipeline.exec();

    return reply.status(202).send({
      accepted: spans.length,
      project_id: projectId,
    });
  });
}
