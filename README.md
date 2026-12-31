# 🛡️ AgentOps — AI Agent Observability & LLMOps Platform (100% TypeScript)

A full-stack, production-grade **observability, evaluation, replay, and FinOps platform** built for autonomous AI agents and LLM applications.

Track every reasoning step, tool call, retry, token cost, guardrail violation, and multi-turn conversation in real time—with non-blocking instrumentation, streaming chat UI, and local GPU LLM support via **Ollama**.

---

## ✨ Key Features

### 🔍 Observability & Distributed Tracing
- **Hierarchical Execution Tracing:** Captures nested `Session → Agent → Retriever → LLM → Tool` execution trees via Node.js `AsyncLocalStorage`.
- **Interactive SVG Execution DAG & Waterfall Flamegraph:** Visualize multi-agent branching, step latencies, retries, and bottlenecks on `/traces/[traceId]`.
- **Real-Time Live Tail (SSE):** Server-Sent Events backed by Redis Pub/Sub stream incoming spans and guardrail alerts live to the dashboard.
- **Non-Blocking TypeScript SDK (`@agentops/sdk`):** In-memory batch queue with race-safe `flush()`, `withRetry()`, and 1-line `wrapOpenAI()` auto-instrumentation.

### 🛡️ Guardrails, Security & Reliability
- **Edge PII Redaction:** Automatically scrubs emails, API keys (`sk-...`), Bearer tokens, SSNs, and card numbers before spans hit storage.
- **Prompt Injection & Jailbreak Detection:** Flags adversarial instructions (`ignore previous instructions`, system prompt exfiltration, jailbreak patterns) as critical guardrail events.
- **Infinite Tool-Loop Detection:** Tracks repeated tool calls per trace in Redis and flags thrashing agents (`loop_detected`).
- **SLO Alerting & Webhooks:** Configure threshold rules for `error_rate`, `p95_latency_ms`, `loop_detected`, and `hourly_cost_usd` with Slack/Discord webhook delivery.

### 🧪 LLMOps: Prompts, Datasets, Evals & Time-Travel Replay
- **Prompt Registry & Versioning:** Manage `v1`, `v2`, `v3` system prompts, models, and `production` / `staging` environment tags in PostgreSQL.
- **Golden Test Suites & Trace Promotion:** Promote any production trace directly into a test dataset (including expected tool trajectories).
- **Hybrid Evaluation Engine & A/B Diffing:** Score outputs using deterministic rules (`contains_keywords`, `json_valid`, `latency_under_ms`, `tool_trajectory_match`) + **LLM-as-a-Judge**, and diff two runs side-by-side for improvements and regressions.
- **Time-Travel Trace Replay Sandbox:** Fork any production trace, override the model or system prompt, and **deterministically mock recorded tool responses** to debug safely without side effects.
- **CI/CD Regression Gate CLI (`@agentops/cli`):** Fail pull requests automatically (`exit 1`) when prompt pass rates drop below your threshold.

### 💬 Streaming Chat Playground, Universal Proxy & SQLite Persistence
- **Real-Time Streaming Chat (`/chat`):** Token-by-token SSE streaming, animated **Thinking...** indicator, TTFT (Time To First Token), `tok/s` speed, Rich Markdown formatting, and 1-click copyable code blocks.
- **Zero-Code Universal Proxy (`/v1/proxy/chat/completions`):** Point any OpenAI-compatible SDK, Ollama model, or VS Code coding assistant (Continue.dev, Cline, Roo Code) to AgentOps.
- **SQLite Conversation & Feedback Store (`backend/data/agentops.db`):** Persists multi-turn chat sessions, `👍 / 👎` human ratings, and full JSON export.
- **FinOps Cost Attribution:** Tracks prompt, completion, and **cached-token** discounts across OpenAI, Anthropic, Gemini, and free local Ollama models.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    Agent[TS SDK / Coding Copilot / Chat UI] -->|POST /v1/spans/batch or /v1/proxy| API[Fastify API :4000]
    API -->|XADD| Redis[(Redis Streams + Pub/Sub)]
    Redis -->|XREADGROUP| Worker[Stream Worker\nPII + Injection + Loop + Cost]
    Worker -->|Bulk Insert| CH[(ClickHouse :8123\nSpans & Guardrails)]
    Worker -->|Publish| SSE[Live Tail SSE]
    API -->|Prompts, Datasets, Evals, Keys, Alerts| PG[(PostgreSQL :5432)]
    API -->|Chat History & Feedback| SQLite[(SQLite\nbackend/data/agentops.db)]
    API <-->|Local GPU LLM| Ollama[Ollama :11434\nqwen2.5:3b / 0.5b]
    UI[Next.js Dashboard :3000] <--> API
    UI <--> SSE
    CLI[CI/CD Eval CLI] --> API
```

---

## 📁 Project Structure

```text
agentops/
├── backend/                 # Fastify API, Redis Stream Worker, Proxy, Evals, Replay, SQLite
│   ├── src/
│   │   ├── routes/          # ingest, traces, prompts, datasets, evals, replay, alerts, keys, stream, proxy, history, admin
│   │   ├── services/        # pricing, pii, guardrails, llmRunner, evaluator
│   │   ├── db/              # pgPool, redis, chClient, sqlite (sql.js)
│   │   ├── index.ts         # API server entrypoint
│   │   └── worker.ts        # Async Redis Streams consumer
│   └── data/agentops.db     # Embedded SQLite database (auto-created)
├── frontend/                # Next.js 14 + Tailwind CSS Observability Dashboard (:3000)
│   └── src/
│       ├── components/      # Sidebar, AgentDag (SVG), MarkdownRenderer (Copyable Code Blocks)
│       └── app/
│           ├── page.tsx         # Overview, FinOps KPIs & Live Tail Trace Feed
│           ├── traces/[traceId] # Interactive Agent DAG, Waterfall Flamegraph & Replay Sandbox
│           ├── chat/            # Streaming SQLite Chat Playground + 👍/👎 Feedback
│           ├── evals/           # Prompt Registry, Datasets & A/B Comparison Matrix
│           ├── alerts/          # SLO Alert Rules & Live Evaluator
│           └── settings/        # API Key Lifecycle & Metrics Reset Controls
├── sdk/typescript/          # Zero-dependency TypeScript SDK (@agentops/sdk)
│   └── examples/            # demo-agent.ts & real-agent.ts (Ollama / Cloud)
├── cli/                     # CI/CD Regression Gate CLI (@agentops/cli)
├── infra/                   # ClickHouse & PostgreSQL init schemas
├── .github/workflows/       # GitHub Actions PR Evaluation Gate
└── docker-compose.yml       # PostgreSQL, ClickHouse, Redis
```

---

## ⚙️ Prerequisites & Environment Setup

* **Node.js** `20+` (or `22+`)
* **Docker Desktop** (for PostgreSQL, ClickHouse, Redis)
* **Ollama** *(optional, for local GPU inference)*

### 1. Backend Environment (`backend/.env`)
Create `backend/.env`:

```env
PORT=4000

# Optional: Point Evals, LLM-as-a-Judge & Replay to your local Ollama model (free)
OPENAI_BASE_URL=http://127.0.0.1:11434/v1
OPENAI_API_KEY=ollama
JUDGE_MODEL=qwen2.5:3b
```

*(To use OpenAI instead, set `OPENAI_BASE_URL=https://api.openai.com/v1`, `OPENAI_API_KEY=sk-...`, and `JUDGE_MODEL=gpt-4o-mini`.)*

### 2. Frontend Environment (`frontend/.env.local`)
Create `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://127.0.0.1:4000
```

### 3. One-Time Dependency Install
```bash
cd backend && npm install && cd ..
cd frontend && npm install && cd ..
cd sdk/typescript && npm install && npm run build && cd ../..
cd cli && npm install && cd ..
```

---

## 🚀 Daily Startup Guide (Step-by-Step)

### 1. Start Databases (Docker)
```bash
cd /d/Zprojects/agentops
docker compose up -d
docker compose ps   # Verify postgres, clickhouse, and redis are Up
```

### 2. Start Local Ollama (Memory-Optimized for 4 GB VRAM / 8 GB RAM Laptops)
When running Docker Desktop, Node, and a browser simultaneously on a 4 GB VRAM / 8 GB RAM machine, stop any default background Ollama tray process first and launch Ollama with a **`1024` context window** so the KV cache fits cleanly in VRAM:

```bash
# Stop default background Ollama process (Git Bash on Windows)
taskkill //IM "ollama app.exe" //F 2>/dev/null || true
taskkill //IM ollama.exe //F 2>/dev/null || true

# Start Ollama with compact KV cache (keep this terminal open)
OLLAMA_CONTEXT_LENGTH=1024 ollama serve
```

*(If system RAM is very low, pull the lightweight 397 MB model with `ollama pull qwen2.5:0.5b`, or select `agentops-demo` inside `/chat` for zero-RAM simulation.)*

### 3. Start Backend API, Stream Worker & Frontend (3 Terminals)

**Terminal 1 — Fastify API (`:4000`):**
```bash
cd /d/Zprojects/agentops/backend
npm run dev:api
```

**Terminal 2 — Async Stream Worker:**
```bash
cd /d/Zprojects/agentops/backend
npm run dev:worker
```

**Terminal 3 — Next.js Dashboard (`:3000`):**
```bash
cd /d/Zprojects/agentops/frontend
npm run dev
```

Open **`http://localhost:3000`** in your browser!

---

## 🔌 Connecting Agents & Coding Copilots

### Option A: Zero-Code Universal Proxy (`http://127.0.0.1:4000/v1/proxy`)
Point **Continue.dev**, **Cline**, **Roo Code**, or any OpenAI-compatible client to `http://127.0.0.1:4000/v1/proxy`:

```bash
curl http://127.0.0.1:4000/v1/proxy/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "qwen2.5:3b",
    "messages": [{"role": "user", "content": "Explain Redis Streams in 2 lines."}]
  }'
```

* To route to **Groq** or **OpenRouter**, pass header `X-Upstream-Url: https://api.groq.com/openai/v1` (or `https://openrouter.ai/api/v1`) along with your `Authorization: Bearer <KEY>`.

### Option B: TypeScript SDK (`@agentops/sdk`)
```ts
import OpenAI from "openai";
import { AgentOpsClient } from "./sdk/typescript/src";

const agentops = new AgentOpsClient({
  apiKey: "ao_dev_local_key",
  endpoint: "http://127.0.0.1:4000",
});

const openai = agentops.wrapOpenAI(
  new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
);

await agentops.observe({ name: "my_coding_agent", spanType: "agent" }, async () => {
  await openai.chat.completions.create({
    model: "gpt-4o",
    messages: [{ role: "user", content: "Refactor this module." }],
  });
});

await agentops.shutdown();
```

### Option C: Run Built-in Multi-Agent Demos
```bash
# Multi-agent workflow (RAG + LLM + Retry recovery + Infinite loop incident)
cd /d/Zprojects/agentops/sdk/typescript
npm run demo

# Real local Ollama code-review agent
MODEL=qwen2.5:3b npx tsx examples/real-agent.ts
```

---

## 🧪 CI/CD Regression Gate CLI

Run evaluations from terminal or GitHub Actions (`.github/workflows/agent-evals.yml`):

```bash
cd /d/Zprojects/agentops/cli
npm run eval -- \
  --dataset <DATASET_UUID> \
  --prompt-version <PROMPT_VERSION_UUID> \
  --min-pass-rate 0.70
```

---

## 🧹 Resetting Metrics, Tokens & Data

* **From UI:** Go to **`http://localhost:3000/settings` → Reset Metrics, Tokens & Data**.
* **From Terminal:**
  ```bash
  # Clear traces, tokens, costs & loop counters (keeps prompts, datasets & API keys)
  curl -X POST http://127.0.0.1:4000/v1/admin/reset \
    -H "Content-Type: application/json" \
    -d '{"scope":"telemetry"}'
  ```

---

## 📡 API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `POST` | `/v1/spans/batch` | High-throughput batch span ingestion (`X-API-Key` auth) |
| `GET` | `/v1/traces` | List aggregated traces with latency, tokens, cost & errors |
| `GET` | `/v1/traces/:traceId` | Full span tree + guardrail events for a trace |
| `GET` | `/v1/analytics/overview` | 24h/72h FinOps, p50/p95 latency, cache savings & incident KPIs |
| `GET` | `/v1/stream/events` | Real-time SSE Live Tail stream |
| `POST` | `/v1/proxy/chat/completions` | Zero-code OpenAI/Ollama reverse proxy with streaming |
| `GET/POST` | `/v1/prompts` | Prompt registry & version bumping |
| `GET/POST` | `/v1/datasets` | Golden datasets & `from-trace/:traceId` promotion |
| `POST` | `/v1/evals/run` & `/compare` | Hybrid eval runner & side-by-side A/B diffing |
| `POST` | `/v1/traces/:traceId/replay` | Time-travel trace replay with mocked tool responses |
| `GET/POST` | `/v1/alerts/rules` & `/evaluate` | SLO alert rules & webhook evaluation |
| `GET/POST/DELETE` | `/v1/keys` | API key generation & revocation |
| `GET/POST/DELETE` | `/v1/history/sessions` | SQLite chat session & message persistence |
| `POST/GET` | `/v1/history/feedback` & `/export` | `👍 / 👎` trace feedback & JSON history export |
| `POST` | `/v1/admin/reset` | Reset `telemetry`, `evals`, or `all` data |

---

## 🛠️ Windows / Git Bash Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| `502 TypeError: fetch failed` in `/chat` | Ollama is not running | Run `OLLAMA_CONTEXT_LENGTH=1024 ollama serve` |
| `cudaMalloc failed: out of memory` | `qwen2.5:3b` + Docker exceeds free RAM/VRAM | Use `OLLAMA_CONTEXT_LENGTH=1024`, switch to `qwen2.5:0.5b`, or select `agentops-demo` |
| `500 ECONNREFUSED` / `socket hang up` | Docker containers stopped | Run `cd /d/Zprojects/agentops && docker compose up -d` |
| `taskkill /PID` fails in Git Bash | MSYS path rewriting | Use double slashes: `taskkill //PID <id> //F` |
| Port `8000` conflict on Windows | Another local server bound to `127.0.0.1:8000` | Keep `PORT=4000` in `backend/.env` |