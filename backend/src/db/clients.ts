import { Pool } from "pg";
import Redis from "ioredis";
import { createClient, ClickHouseClient } from "@clickhouse/client";
import { config } from "../config";

export const pgPool = new Pool({
  connectionString: config.postgresUrl,
  max: 10,
});

export const redis = new Redis(config.redisUrl, {
  maxRetriesPerRequest: null,
});

export const chClient: ClickHouseClient = createClient({
  url: config.clickhouseUrl,
  username: config.clickhouseUser,
  password: config.clickhousePassword,
  database: config.clickhouseDb,
  clickhouse_settings: {
    date_time_input_format: "best_effort",
  },
});

export async function closeClients(): Promise<void> {
  await Promise.all([pgPool.end(), redis.quit(), chClient.close()]);
}
