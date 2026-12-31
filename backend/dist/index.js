"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fastify_1 = __importDefault(require("fastify"));
const cors_1 = __importDefault(require("@fastify/cors"));
const config_1 = require("./config");
const clients_1 = require("./db/clients");
const ingest_1 = require("./routes/ingest");
const traces_1 = require("./routes/traces");
const app = (0, fastify_1.default)({ logger: true });
async function start() {
    await app.register(cors_1.default, { origin: true });
    app.get("/health", async () => ({ status: "ok" }));
    await app.register(ingest_1.ingestRoutes);
    await app.register(traces_1.traceRoutes);
    app.addHook("onClose", async () => {
        await (0, clients_1.closeClients)();
    });
    await app.listen({ port: config_1.config.port, host: "0.0.0.0" });
}
start().catch((err) => {
    app.log.error(err);
    process.exit(1);
});
