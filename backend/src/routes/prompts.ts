import { FastifyInstance } from "fastify";
import { z } from "zod";
import { pgPool } from "../db/clients";

const CreatePromptSchema = z.object({
  project_id: z.string().uuid().default("11111111-1111-1111-1111-111111111111"),
  slug: z.string().min(1),
  description: z.string().optional(),
  model: z.string().min(1),
  system_prompt: z.string().min(1),
  user_template: z.string().optional(),
  hyperparams: z.record(z.unknown()).default({}),
  environment_tag: z.string().optional(),
});

const CreateVersionSchema = z.object({
  model: z.string().min(1),
  system_prompt: z.string().min(1),
  user_template: z.string().optional(),
  hyperparams: z.record(z.unknown()).default({}),
  environment_tag: z.string().optional(),
});

export async function promptRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { project_id?: string } }>("/v1/prompts", async (req) => {
    const projectId = req.query.project_id ?? "11111111-1111-1111-1111-111111111111";
    const res = await pgPool.query(
      `SELECT p.*,
        COALESCE(json_agg(pv ORDER BY pv.version_number DESC) FILTER (WHERE pv.id IS NOT NULL), '[]') AS versions
       FROM prompts p
       LEFT JOIN prompt_versions pv ON pv.prompt_id = p.id
       WHERE p.project_id = $1
       GROUP BY p.id
       ORDER BY p.created_at DESC`,
      [projectId]
    );
    return { prompts: res.rows };
  });

  app.post("/v1/prompts", async (req, reply) => {
    const parsed = CreatePromptSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const d = parsed.data;

    const client = await pgPool.connect();
    try {
      await client.query("BEGIN");
      const promptRes = await client.query(
        `INSERT INTO prompts (project_id, slug, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (project_id, slug) DO UPDATE SET description = COALESCE(EXCLUDED.description, prompts.description)
         RETURNING *`,
        [d.project_id, d.slug, d.description ?? null]
      );
      const prompt = promptRes.rows[0];

      const maxRes = await client.query<{ max_ver: number }>(
        "SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM prompt_versions WHERE prompt_id = $1",
        [prompt.id]
      );
      const nextVer = Number(maxRes.rows[0].max_ver) + 1;

      const verRes = await client.query(
        `INSERT INTO prompt_versions (prompt_id, version_number, model, system_prompt, user_template, hyperparams, environment_tag)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          prompt.id,
          nextVer,
          d.model,
          d.system_prompt,
          d.user_template ?? null,
          JSON.stringify(d.hyperparams),
          d.environment_tag ?? null,
        ]
      );

      await client.query("COMMIT");
      return reply.status(201).send({ prompt, version: verRes.rows[0] });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  });

  app.post<{ Params: { promptId: string } }>(
    "/v1/prompts/:promptId/versions",
    async (req, reply) => {
      const parsed = CreateVersionSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.flatten() });
      }
      const d = parsed.data;
      const { promptId } = req.params;

      const maxRes = await pgPool.query<{ max_ver: number }>(
        "SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM prompt_versions WHERE prompt_id = $1",
        [promptId]
      );
      const nextVer = Number(maxRes.rows[0].max_ver) + 1;

      const verRes = await pgPool.query(
        `INSERT INTO prompt_versions (prompt_id, version_number, model, system_prompt, user_template, hyperparams, environment_tag)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          promptId,
          nextVer,
          d.model,
          d.system_prompt,
          d.user_template ?? null,
          JSON.stringify(d.hyperparams),
          d.environment_tag ?? null,
        ]
      );
      return reply.status(201).send({ version: verRes.rows[0] });
    }
  );
}
