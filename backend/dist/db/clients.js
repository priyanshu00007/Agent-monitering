"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.chClient = exports.redis = exports.pgPool = void 0;
exports.closeClients = closeClients;
const pg_1 = require("pg");
const ioredis_1 = __importDefault(require("ioredis"));
const client_1 = require("@clickhouse/client");
const config_1 = require("../config");
exports.pgPool = new pg_1.Pool({
    connectionString: config_1.config.postgresUrl,
    max: 10,
});
exports.redis = new ioredis_1.default(config_1.config.redisUrl, {
    maxRetriesPerRequest: null,
});
exports.chClient = (0, client_1.createClient)({
    url: config_1.config.clickhouseUrl,
    username: config_1.config.clickhouseUser,
    password: config_1.config.clickhousePassword,
    database: config_1.config.clickhouseDb,
    clickhouse_settings: {
        date_time_input_format: "best_effort",
    },
});
async function closeClients() {
    await Promise.all([exports.pgPool.end(), exports.redis.quit(), exports.chClient.close()]);
}
