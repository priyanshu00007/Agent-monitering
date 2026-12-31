import crypto from "node:crypto";
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { getSqliteDb, persistSqlite, querySqlite } from "../db/sqlite";

const CreateSessionSchema = z.object({
  id: z.string().optional(),
  title: z.string().default("New Agent Chat"),
  model: z.string().default("qwen2.5:3b"),
  system_prompt: z.string().default("You are a concise, helpful AI coding assistant."),
});

const AddMessageSchema = z.object({
  id: z.string().optional(),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  trace_id: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  tokens: z.number().int().default(0),
  latency_ms: z.number().int().default(0),
  is_error: z.boolean().default(false),
});

const FeedbackSchema = z.object({
  trace_id: z.string().min(1),
  rating: z.union([z.literal(1), z.literal(-1)]),
  comment: z.string().optional(),
});

export async function historyRoutes(app: FastifyInstance): Promise<void> {
  app.get("/v1/history/sessions", async () => {
    const db = await getSqliteDb();
    const sessions = querySqlite(
      db,
      `SELECT s.*, COUNT(m.id) AS message_count
       FROM chat_sessions s
       LEFT JOIN chat_messages m ON m.session_id = s.id
       GROUP BY s.id
       ORDER BY s.updated_at DESC`
    );
    return { sessions };
  });

  app.post("/v1/history/sessions", async (req, reply) => {
    const parsed = CreateSessionSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const db = await getSqliteDb();
    const now = new Date().toISOString();
    const id = parsed.data.id ?? `sess_${crypto.randomUUID().slice(0, 12)}`;

    db.run(
      `INSERT INTO chat_sessions (id, title, model, system_prompt, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, parsed.data.title, parsed.data.model, parsed.data.system_prompt, now, now]
    );
    persistSqlite();

    return reply.status(201).send({
      session: { id, ...parsed.data, created_at: now, updated_at: now },
    });
  });

  app.get<{ Params: { sessionId: string } }>(
    "/v1/history/sessions/:sessionId",
    async (req, reply) => {
      const db = await getSqliteDb();
      const sessions = querySqlite(db, "SELECT * FROM chat_sessions WHERE id = ?", [
        req.params.sessionId,
      ]);
      if (sessions.length === 0) return reply.status(404).send({ error: "Session not found" });

      const messages = querySqlite(
        db,
        `SELECT m.*, f.rating AS feedback_rating
         FROM chat_messages m
         LEFT JOIN trace_feedback f ON f.trace_id = m.trace_id
         WHERE m.session_id = ?
         ORDER BY m.created_at ASC`,
        [req.params.sessionId]
      );
      return { session: sessions[0], messages };
    }
  );

  app.post<{ Params: { sessionId: string } }>(
    "/v1/history/sessions/:sessionId/messages",
    async (req, reply) => {
      const parsed = AddMessageSchema.safeParse(req.body ?? {});
      if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

      const db = await getSqliteDb();
      const now = new Date().toISOString();
      const id = parsed.data.id ?? `msg_${crypto.randomUUID().slice(0, 12)}`;
      const d = parsed.data;

      db.run(
        `INSERT INTO chat_messages (id, session_id, role, content, trace_id, model, tokens, latency_ms, is_error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.params.sessionId,
          d.role,
          d.content,
          d.trace_id ?? null,
          d.model ?? null,
          d.tokens,
          d.latency_ms,
          d.is_error ? 1 : 0,
          now,
        ]
      );

      // Update session title from first user message if still default
      if (d.role === "user") {
        const snippet = d.content.slice(0, 48);
        db.run(
          `UPDATE chat_sessions
           SET updated_at = ?,
               title = CASE WHEN title = 'New Agent Chat' THEN ? ELSE title END
           WHERE id = ?`,
          [now, snippet, req.params.sessionId]
        );
      } else {
        db.run("UPDATE chat_sessions SET updated_at = ? WHERE id = ?", [
          now,
          req.params.sessionId,
        ]);
      }

      persistSqlite();
      return reply.status(201).send({ id, created_at: now });
    }
  );

  app.delete<{ Params: { sessionId: string } }>(
    "/v1/history/sessions/:sessionId",
    async (req) => {
      const db = await getSqliteDb();
      db.run("DELETE FROM chat_messages WHERE session_id = ?", [req.params.sessionId]);
      db.run("DELETE FROM chat_sessions WHERE id = ?", [req.params.sessionId]);
      persistSqlite();
      return { deleted: true };
    }
  );

  app.post("/v1/history/feedback", async (req, reply) => {
    const parsed = FeedbackSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.status(400).send({ error: parsed.error.flatten() });

    const db = await getSqliteDb();
    const now = new Date().toISOString();
    const id = `fb_${crypto.randomUUID().slice(0, 12)}`;

    // Replace previous rating for the same trace_id
    db.run("DELETE FROM trace_feedback WHERE trace_id = ?", [parsed.data.trace_id]);
    db.run(
      "INSERT INTO trace_feedback (id, trace_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)",
      [id, parsed.data.trace_id, parsed.data.rating, parsed.data.comment ?? null, now]
    );
    persistSqlite();
    return reply.status(201).send({ ok: true, id });
  });

  app.get("/v1/history/feedback", async () => {
    const db = await getSqliteDb();
    const feedback = querySqlite(db, "SELECT * FROM trace_feedback ORDER BY created_at DESC");
    return { feedback };
  });

  app.get("/v1/history/export", async () => {
    const db = await getSqliteDb();
    const sessions = querySqlite(db, "SELECT * FROM chat_sessions ORDER BY updated_at DESC");
    const messages = querySqlite(db, "SELECT * FROM chat_messages ORDER BY created_at ASC");
    const feedback = querySqlite(db, "SELECT * FROM trace_feedback ORDER BY created_at DESC");
    return { exported_at: new Date().toISOString(), sessions, messages, feedback };
  });
}
