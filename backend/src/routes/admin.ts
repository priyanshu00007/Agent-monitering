import { FastifyInstance } from "fastify";
import { z } from "zod";
import { chClient, pgPool, redis } from "../db/clients";

const ResetSchema = z.object({
  scope: z.enum(["telemetry", "evals", "all"]).default("telemetry"),
});

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/admin/reset", async (req, reply) => {
    const parsed = ResetSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }

    const { scope } = parsed.data;
    const cleared: string[] = [];

    if (scope === "telemetry" || scope === "all") {
      await chClient.command({ query: "TRUNCATE TABLE IF EXISTS agentops.spans" });
      await chClient.command({ query: "TRUNCATE TABLE IF EXISTS agentops.guardrail_events" });

      // Clear Redis loop detection counters
      const loopKeys = await redis.keys("agentops:loop:*");
      if (loopKeys.length > 0) {
        await redis.del(...loopKeys);
      }
      cleared.push("spans", "guardrail_events", "redis_loop_counters");
    }

    if (scope === "evals" || scope === "all") {
      await pgPool.query("TRUNCATE TABLE eval_results, eval_runs RESTART IDENTITY CASCADE");
      cleared.push("eval_runs", "eval_results");
    }

    if (scope === "all") {
      await pgPool.query(
        "TRUNCATE TABLE dataset_items, datasets, prompt_versions, prompts, alert_rules RESTART IDENTITY CASCADE"
      );
      cleared.push("datasets", "prompts", "alert_rules");
    }

    return { ok: true, scope, cleared };
  });
}
