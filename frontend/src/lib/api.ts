export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:4000";

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API ${res.status}: ${errText}`);
  }
  return res.json() as Promise<T>;
}

export function parseUtcMs(ts: string): number {
  if (!ts) return 0;
  const iso = ts.includes("T") ? ts : ts.replace(" ", "T") + "Z";
  return Date.parse(iso);
}

export function prettyJson(raw: unknown): string {
  if (typeof raw === "string") {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  }
  return JSON.stringify(raw ?? {}, null, 2);
}

export interface TraceSummary {
  trace_id: string;
  session_id: string | null;
  started_at: string;
  ended_at: string;
  total_duration_ms: string | number;
  span_count: string | number;
  total_tokens: string | number;
  total_cost_usd: number;
  total_retries: string | number;
  error_count: string | number;
  models_used: string[];
}

export interface SpanRecord {
  span_id: string;
  trace_id: string;
  parent_span_id: string | null;
  name: string;
  span_type: string;
  status: string;
  start_time: string;
  end_time: string;
  duration_ms: number;
  provider: string | null;
  model: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  cached_tokens: number;
  total_tokens: number;
  cost_usd: number;
  retry_count: number;
  error_type: string | null;
  error_message: string | null;
  input_json: string;
  output_json: string;
  attributes_json: string;
}

export interface GuardrailEvent {
  event_id: string;
  trace_id: string;
  span_id: string;
  rule_type: string;
  severity: string;
  details: string;
  created_at: string;
}

export interface AnalyticsOverview {
  total_traces: string | number;
  total_spans: string | number;
  total_cost_usd: number;
  total_tokens: string | number;
  total_cached_tokens: string | number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  error_spans: string | number;
  loop_incidents: string | number;
  total_retries: string | number;
}
