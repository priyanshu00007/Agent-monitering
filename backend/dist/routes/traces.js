"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.traceRoutes = traceRoutes;
const clients_1 = require("../db/clients");
async function traceRoutes(app) {
    app.get("/v1/traces", async (request) => {
        const projectId = request.query.project_id ?? "11111111-1111-1111-1111-111111111111";
        const limit = Math.min(Number(request.query.limit ?? 50), 200);
        const statusFilter = request.query.status;
        const whereStatus = statusFilter ? "AND status = {status:String}" : "";
        const query = `
      SELECT
        trace_id,
        any(session_id) AS session_id,
        min(start_time) AS started_at,
        max(end_time) AS ended_at,
        dateDiff('millisecond', min(start_time), max(end_time)) AS total_duration_ms,
        count() AS span_count,
        sum(total_tokens) AS total_tokens,
        sum(cost_usd) AS total_cost_usd,
        sum(retry_count) AS total_retries,
        countIf(status IN ('error', 'loop_detected')) AS error_count,
        groupArray(DISTINCT model) AS models_used
      FROM agentops.spans
      WHERE project_id = {project_id:String} ${whereStatus}
      GROUP BY trace_id
      ORDER BY started_at DESC
      LIMIT {limit:UInt32}
    `;
        const result = await clients_1.chClient.query({
            query,
            query_params: {
                project_id: projectId,
                limit,
                ...(statusFilter ? { status: statusFilter } : {}),
            },
            format: "JSONEachRow",
        });
        const traces = await result.json();
        return { traces };
    });
    app.get("/v1/traces/:traceId", async (request) => {
        const { traceId } = request.params;
        const [spansRes, guardrailsRes] = await Promise.all([
            clients_1.chClient.query({
                query: `
            SELECT *
            FROM agentops.spans
            WHERE trace_id = {trace_id:String}
            ORDER BY start_time ASC
          `,
                query_params: { trace_id: traceId },
                format: "JSONEachRow",
            }),
            clients_1.chClient.query({
                query: `
            SELECT *
            FROM agentops.guardrail_events
            WHERE trace_id = {trace_id:String}
            ORDER BY created_at ASC
          `,
                query_params: { trace_id: traceId },
                format: "JSONEachRow",
            }),
        ]);
        return {
            trace_id: traceId,
            spans: await spansRes.json(),
            guardrail_events: await guardrailsRes.json(),
        };
    });
    app.get("/v1/analytics/overview", async (request) => {
        const projectId = request.query.project_id ?? "11111111-1111-1111-1111-111111111111";
        const hours = Math.min(Number(request.query.hours ?? 24), 720);
        const res = await clients_1.chClient.query({
            query: `
          SELECT
            count(DISTINCT trace_id) AS total_traces,
            count() AS total_spans,
            sum(cost_usd) AS total_cost_usd,
            sum(total_tokens) AS total_tokens,
            sum(cached_tokens) AS total_cached_tokens,
            quantile(0.50)(duration_ms) AS p50_latency_ms,
            quantile(0.95)(duration_ms) AS p95_latency_ms,
            countIf(status = 'error') AS error_spans,
            countIf(status = 'loop_detected') AS loop_incidents,
            sum(retry_count) AS total_retries
          FROM agentops.spans
          WHERE project_id = {project_id:String}
            AND start_time >= now() - INTERVAL {hours:UInt32} HOUR
        `,
            query_params: { project_id: projectId, hours },
            format: "JSONEachRow",
        });
        const rows = (await res.json());
        return rows[0] ?? {};
    });
}
