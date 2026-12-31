import crypto from "crypto";
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { pgPool, redis } from "../db/clients";

const CreateKeySchema = z.object({
  project_id: z.string().uuid().default("11111111-1111-1111-1111-111111111111"),
  name: z.string().min(1),
});

export async function keyRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { project_id?: string } }>("/v1/keys", async (req) => {
    const projectId = req.query.project_id ?? "11111111-1111-1111-1111-111111111111";
    const res = await pgPool.query(
      "SELECT id, project_id, name, key_prefix, is_active, created_at FROM api_keys WHERE project_id = $1 ORDER BY created_at DESC",
      [projectId]
    );
    return { keys: res.rows };
  });

  app.post("/v1/keys", async (req, reply) => {
    const parsed = CreateKeySchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const rawSecret = `ao_live_${crypto.randomBytes(20).toString("hex")}`;
    const keyHash = crypto.createHash("sha256").update(rawSecret).digest("hex");
    const prefix = rawSecret.slice(0, 12);

    const res = await pgPool.query(
      `INSERT INTO api_keys (project_id, name, key_prefix, key_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, project_id, name, key_prefix, is_active, created_at`,
      [parsed.data.project_id, parsed.data.name, prefix, keyHash]
    );

    return reply.status(201).send({
      key: res.rows[0],
      plaintext_secret: rawSecret,
    });
  });

  app.delete<{ Params: { keyId: string } }>("/v1/keys/:keyId", async (req, reply) => {
    const res = await pgPool.query<{ key_hash: string }>(
      "UPDATE api_keys SET is_active = FALSE WHERE id = $1 RETURNING key_hash",
      [req.params.keyId]
    );
    if (res.rowCount === 0) return reply.status(404).send({ error: "Key not found" });

    await redis.del(`agentops:apikey:${res.rows[0].key_hash}`);
    return { revoked: true };
  });
}
