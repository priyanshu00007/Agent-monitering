import { FastifyInstance } from "fastify";
import { z } from "zod";
import { chClient, pgPool } from "../db/clients";

const CreateDatasetSchema = z.object({
  project_id: z.string().uuid().default("11111111-1111-1111-1111-111111111111"),
  name: z.string().min(1),
  description: z.string().optional(),
});

const AddItemSchema = z.object({
  input_data: z.record(z.unknown()),
  expected_output: z.unknown().optional(),
  expected_tools: z.array(z.string()).optional(),
  source_trace_id: z.string().optional(),
});

export async function datasetRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { project_id?: string } }>("/v1/datasets", async (req) => {
    const projectId = req.query.project_id ?? "11111111-1111-1111-1111-111111111111";
    const res = await pgPool.query(
      `SELECT d.*, COUNT(di.id)::int AS item_count
       FROM datasets d
       LEFT JOIN dataset_items di ON di.dataset_id = d.id
       WHERE d.project_id = $1
       GROUP BY d.id
       ORDER BY d.created_at DESC`,
      [projectId]
    );
    return { datasets: res.rows };
  });

  app.post("/v1/datasets", async (req, reply) => {
    const parsed = CreateDatasetSchema.safeParse(req.body);
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const res = await pgPool.query(
      "INSERT INTO datasets (project_id, name, description) VALUES ($1, $2, $3) RETURNING *",
      [parsed.data.project_id, parsed.data.name, parsed.data.description ?? null]
    );
    return reply.status(201).send({ dataset: res.rows[0] });
  });

  app.get<{ Params: { datasetId: string } }>("/v1/datasets/:datasetId/items", async (req) => {
    const res = await pgPool.query(
      "SELECT * FROM dataset_items WHERE dataset_id = $1 ORDER BY created_at DESC",
      [req.params.datasetId]
    );
    return { items: res.rows };
  });

  app.post<{ Params: { datasetId: string } }>(
    "/v1/datasets/:datasetId/items",
    async (req, reply) => {
      const parsed = AddItemSchema.safeParse(req.body);
      if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });
      const d = parsed.data;

      const res = await pgPool.query(
        `INSERT INTO dataset_items (dataset_id, input_data, expected_output, expected_tools, source_trace_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          req.params.datasetId,
          JSON.stringify(d.input_data),
          d.expected_output !== undefined ? JSON.stringify(d.expected_output) : null,
          d.expected_tools !== undefined ? JSON.stringify(d.expected_tools) : null,
          d.source_trace_id ?? null,
        ]
      );
      return reply.status(201).send({ item: res.rows[0] });
    }
  );

  // Promote a production trace directly into a Golden Test Case
  app.post<{ Params: { datasetId: string; traceId: string } }>(
    "/v1/datasets/:datasetId/from-trace/:traceId",
    async (req, reply) => {
      const { datasetId, traceId } = req.params;

      const spansRes = await chClient.query({
        query: "SELECT * FROM agentops.spans WHERE trace_id = {trace_id:String} ORDER BY start_time ASC",
        query_params: { trace_id: traceId },
        format: "JSONEachRow",
      });
      const spans = (await spansRes.json()) as Array<Record<string, any>>;

      if (spans.length === 0) {
        return reply.status(404).send({ error: `Trace ${traceId} not found` });
      }

      const rootSpan = spans.find((s) => !s.parent_span_id) ?? spans[0];
      const toolNames = Array.from(
        new Set(spans.filter((s) => s.span_type === "tool").map((s) => String(s.name)))
      );

      let inputData: unknown = {};
      let expectedOutput: unknown = {};
      try {
        inputData = JSON.parse(rootSpan.input_json || "{}");
      } catch {
        inputData = { raw: rootSpan.input_json };
      }
      try {
        expectedOutput = JSON.parse(rootSpan.output_json || "{}");
      } catch {
        expectedOutput = { raw: rootSpan.output_json };
      }

      const inserted = await pgPool.query(
        `INSERT INTO dataset_items (dataset_id, input_data, expected_output, expected_tools, source_trace_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          datasetId,
          JSON.stringify(inputData),
          JSON.stringify(expectedOutput),
          JSON.stringify(toolNames),
          traceId,
        ]
      );

      return reply.status(201).send({ promoted_item: inserted.rows[0] });
    }
  );
}
