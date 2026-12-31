import Fastify from "fastify";
import cors from "@fastify/cors";
import { config } from "./config";
import { closeClients } from "./db/clients";
import { ingestRoutes } from "./routes/ingest";
import { traceRoutes } from "./routes/traces";
import { promptRoutes } from "./routes/prompts";
import { datasetRoutes } from "./routes/datasets";
import { evalRoutes } from "./routes/evals";
import { replayRoutes } from "./routes/replay";
import { alertRoutes } from "./routes/alerts";
import { keyRoutes } from "./routes/keys";
import { streamRoutes } from "./routes/stream";
import { proxyRoutes } from "./routes/proxy";
import { adminRoutes } from "./routes/admin";
import { historyRoutes } from "./routes/history";

const app = Fastify({ logger: true });

async function start() {
  await app.register(cors, { origin: true });

  app.get("/health", async () => ({ status: "ok" }));

  await app.register(ingestRoutes);
  await app.register(traceRoutes);
  await app.register(promptRoutes);
  await app.register(datasetRoutes);
  await app.register(evalRoutes);
  await app.register(replayRoutes);
  await app.register(alertRoutes);
  await app.register(keyRoutes);
  await app.register(streamRoutes);
  await app.register(proxyRoutes);
  await app.register(adminRoutes);
  await app.register(historyRoutes);

  app.addHook("onClose", async () => {
    await closeClients();
  });

  await app.listen({ port: config.port, host: "0.0.0.0" });
}

start().catch((err) => {
  app.log.error(err);
  process.exit(1);
});
