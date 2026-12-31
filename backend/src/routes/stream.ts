import { FastifyInstance } from "fastify";
import { redis } from "../db/clients";

const LIVE_PUBSUB_CHANNEL = "agentops:pubsub:live";

export async function streamRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/stream/events", async (req, reply) => {
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": "*",
    });

    const sub = redis.duplicate();
    await sub.subscribe(LIVE_PUBSUB_CHANNEL);

    const heartbeat = setInterval(() => {
      reply.raw.write(": ping\n\n");
    }, 15000);

    sub.on("message", (_channel, message) => {
      reply.raw.write(`data: ${message}\n\n`);
    });

    req.raw.on("close", async () => {
      clearInterval(heartbeat);
      await sub.unsubscribe(LIVE_PUBSUB_CHANNEL).catch(() => {});
      await sub.quit().catch(() => {});
    });

    return reply;
  });
}
