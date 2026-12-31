"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  Coins,
  Cpu,
  Radio,
  RefreshCw,
  Repeat,
  Zap,
} from "lucide-react";
import { AnalyticsOverview, API_BASE, apiFetch, TraceSummary } from "@/lib/api";

export default function OverviewPage() {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [traces, setTraces] = useState<TraceSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [liveTail, setLiveTail] = useState(true);
  const [liveFeed, setLiveFeed] = useState<any[]>([]);

  async function loadData(filter = statusFilter) {
    setLoading(true);
    setError(null);
    try {
      const qs = filter ? `&status=${encodeURIComponent(filter)}` : "";
      const [ov, tr] = await Promise.all([
        apiFetch<AnalyticsOverview>("/v1/analytics/overview?hours=72"),
        apiFetch<{ traces: TraceSummary[] }>(`/v1/traces?limit=50${qs}`),
      ]);
      setOverview(ov);
      setTraces(tr.traces ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData(statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    if (!liveTail) return;
    const es = new EventSource(`${API_BASE}/v1/stream/events`);
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        setLiveFeed((prev) => [parsed, ...prev].slice(0, 8));
        void loadData(statusFilter);
      } catch {
        // ignore heartbeat
      }
    };
    return () => es.close();
  }, [liveTail]);

  const totalTokens = Number(overview?.total_tokens ?? 0);
  const cachedTokens = Number(overview?.total_cached_tokens ?? 0);
  const cachePct = totalTokens > 0 ? ((cachedTokens / totalTokens) * 100).toFixed(1) : "0.0";

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Observability & FinOps</h1>
          <p className="text-sm text-slate-400">
            Real-time agent execution traces, latency percentiles, token efficiency, and loop incidents.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setLiveTail((v) => !v)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium border ${
              liveTail
                ? "bg-emerald-950/60 border-emerald-700 text-emerald-300"
                : "bg-slate-900 border-slate-800 text-slate-400"
            }`}
          >
            <Radio className={`w-4 h-4 ${liveTail ? "animate-pulse" : ""}`} />
            {liveTail ? "Live Tail ON" : "Live Tail OFF"}
          </button>
          <button
            onClick={() => void loadData()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-200 border border-slate-700"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg bg-rose-950/50 border border-rose-800 text-rose-300 text-sm">
          Failed to connect to AgentOps API: {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-slate-400 text-xs uppercase font-semibold">
            <span>Total Traces / Spans</span>
            <Zap className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {overview?.total_traces ?? 0}{" "}
            <span className="text-sm font-normal text-slate-400">
              / {overview?.total_spans ?? 0} spans
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-slate-400 text-xs uppercase font-semibold">
            <span>Total Model Cost</span>
            <Coins className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-400">
            ${Number(overview?.total_cost_usd ?? 0).toFixed(5)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {totalTokens.toLocaleString()} tokens ({cachePct}% cached)
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-slate-400 text-xs uppercase font-semibold">
            <span>Latency (p50 / p95)</span>
            <Clock className="w-4 h-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {Number(overview?.p50_latency_ms ?? 0).toFixed(0)}ms{" "}
            <span className="text-sm font-normal text-slate-400">
              / {Number(overview?.p95_latency_ms ?? 0).toFixed(0)}ms
            </span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-slate-400 text-xs uppercase font-semibold">
            <span>Reliability & Loops</span>
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-2xl font-bold text-rose-400">
              {overview?.error_spans ?? 0} errs
            </span>
            <span className="text-sm text-amber-400">
              {overview?.loop_incidents ?? 0} loops
            </span>
            <span className="text-sm text-slate-400">
              {overview?.total_retries ?? 0} retries
            </span>
          </div>
        </div>
      </div>

      {liveFeed.length > 0 && (
        <div className="rounded-xl bg-slate-950 border border-emerald-900/60 p-3 space-y-2">
          <div className="text-xs font-semibold text-emerald-400 uppercase">
            Live Span Stream (SSE)
          </div>
          <div className="flex flex-wrap gap-2">
            {liveFeed.map((e, i) => (
              <Link
                key={`${e.span_id}-${i}`}
                href={`/traces/${e.trace_id}`}
                className="px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-xs font-mono text-slate-300 hover:border-indigo-500"
              >
                {e.name} ({e.status}) · {Number(e.duration_ms).toFixed(0)}ms
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl bg-slate-900/90 border border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-white">Recent Agent Traces</h2>
          <div className="flex items-center gap-2 text-xs">
            {[
              { label: "All", val: "" },
              { label: "OK", val: "ok" },
              { label: "Retries", val: "retry" },
              { label: "Errors", val: "error" },
              { label: "Loop Incidents", val: "loop_detected" },
            ].map((f) => (
              <button
                key={f.label}
                onClick={() => setStatusFilter(f.val)}
                className={`px-3 py-1.5 rounded-md border transition-colors ${
                  statusFilter === f.val
                    ? "bg-indigo-600/20 border-indigo-500 text-indigo-300"
                    : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-950/70 text-slate-400 text-xs uppercase">
              <tr>
                <th className="px-5 py-3">Trace ID</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Models</th>
                <th className="px-5 py-3">Spans</th>
                <th className="px-5 py-3">Duration</th>
                <th className="px-5 py-3">Tokens</th>
                <th className="px-5 py-3">Cost (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {traces.map((t) => {
                const hasErr = Number(t.error_count) > 0;
                const hasRetries = Number(t.total_retries) > 0;
                const models = (t.models_used ?? []).filter(Boolean);

                return (
                  <tr key={t.trace_id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs">
                      <Link
                        href={`/traces/${t.trace_id}`}
                        className="text-indigo-400 hover:text-indigo-300 underline-offset-4 hover:underline"
                      >
                        {t.trace_id}
                      </Link>
                      {t.session_id && (
                        <div className="text-[11px] text-slate-500">{t.session_id}</div>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      {hasErr ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-rose-500/15 text-rose-400 border border-rose-500/30">
                          <AlertTriangle className="w-3 h-3" /> Incident ({t.error_count})
                        </span>
                      ) : hasRetries ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          <Repeat className="w-3 h-3" /> Recovered ({t.total_retries} retry)
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          OK
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {models.length > 0 ? (
                          models.map((m) => (
                            <span
                              key={m}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-xs"
                            >
                              <Cpu className="w-3 h-3 text-slate-400" />
                              {m}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-500 text-xs">—</span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-slate-300">{t.span_count}</td>
                    <td className="px-5 py-3.5 text-slate-300">{t.total_duration_ms} ms</td>
                    <td className="px-5 py-3.5 text-slate-300">
                      {Number(t.total_tokens).toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-emerald-400">
                      ${Number(t.total_cost_usd).toFixed(6)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
