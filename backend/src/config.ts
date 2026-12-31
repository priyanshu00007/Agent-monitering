import dotenv from "dotenv";
dotenv.config();

export const config = {
  port: Number(process.env.PORT ?? 8000),
  postgresUrl:
    process.env.POSTGRES_DSN ??
    "postgresql://agentops:agentops_dev_password@localhost:5432/agentops",
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379/0",
  clickhouseUrl: process.env.CLICKHOUSE_URL ?? "http://localhost:8123",
  clickhouseUser: process.env.CLICKHOUSE_USER ?? "agentops",
  clickhousePassword: process.env.CLICKHOUSE_PASSWORD ?? "agentops_dev_password",
  clickhouseDb: process.env.CLICKHOUSE_DB ?? "agentops",
  spanStreamKey: "agentops:stream:spans",
  spanConsumerGroup: "span_processors",
  enablePiiRedaction: process.env.ENABLE_PII_REDACTION !== "false",
  openaiApiKey: process.env.OPENAI_API_KEY ?? "",
  openaiBaseUrl: process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
  judgeModel: process.env.JUDGE_MODEL ?? "gpt-4o-mini",
};
