"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ingestRoutes = ingestRoutes;
const crypto_1 = __importDefault(require("crypto"));
const config_1 = require("../config");
const clients_1 = require("../db/clients");
const span_1 = require("../types/span");
async function resolveProjectId(apiKey) {
    const keyHash = crypto_1.default.createHash("sha256").update(apiKey).digest("hex");
    const cacheKey = `agentops:apikey:${keyHash}`;
    const cached = await clients_1.redis.get(cacheKey);
    if (cached)
        return cached;
    const res = await clients_1.pgPool.query("SELECT project_id FROM api_keys WHERE key_hash = $1 AND is_active = TRUE", [keyHash]);
    if (res.rowCount === 0)
        return null;
    const projectId = res.rows[0].project_id;
    await clients_1.redis.setex(cacheKey, 300, projectId);
    return projectId;
}
async function ingestRoutes(app) {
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
        const parsed = span_1.SpanBatchRequestSchema.safeParse(request.body);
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
        const pipeline = clients_1.redis.pipeline();
        for (const span of spans) {
            const envelope = { project_id: projectId, span };
            pipeline.xadd(config_1.config.spanStreamKey, "*", "data", JSON.stringify(envelope));
        }
        await pipeline.exec();
        return reply.status(202).send({
            accepted: spans.length,
            project_id: projectId,
        });
    });
}
