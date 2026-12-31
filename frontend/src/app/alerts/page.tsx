"use client";

import { useEffect, useState } from "react";
import { BellRing, Plus, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function AlertsPage() {
  const [rules, setRules] = useState<any[]>([]);
  const [evalRes, setEvalRes] = useState<any>(null);

  const [name, setName] = useState("Infinite Loop Critical Alert");
  const [metric, setMetric] = useState("loop_detected");
  const [threshold, setThreshold] = useState("1");
  const [webhookUrl, setWebhookUrl] = useState("");

  async function loadRules() {
    const res = await apiFetch<{ rules: any[] }>("/v1/alerts/rules");
    setRules(res.rules ?? []);
  }

  useEffect(() => {
    void loadRules();
  }, []);

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/v1/alerts/rules", {
      method: "POST",
      body: JSON.stringify({
        name,
        metric,
        threshold: Number(threshold),
        ...(webhookUrl ? { webhook_url: webhookUrl } : {}),
      }),
    });
    await loadRules();
  }

  async function handleEvaluateNow() {
    const res = await apiFetch<any>("/v1/alerts/evaluate", { method: "POST" });
    setEvalRes(res);
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">SLO Alerts & Reliability</h1>
          <p className="text-sm text-slate-400">
            Configure production thresholds for error rates, p95 latency, cost spikes, and infinite agent loops.
          </p>
        </div>
        <button
          onClick={() => void handleEvaluateNow()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-sm font-medium text-white"
        >
          <BellRing className="w-4 h-4" /> Evaluate Rules Now
        </button>
      </div>

      {evalRes && (
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3 text-xs">
          <div className="font-semibold text-white">Live 1-Hour Metrics Snapshot</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {Object.entries(evalRes.current_metrics ?? {}).map(([k, v]) => (
              <div key={k} className="p-2.5 rounded bg-slate-950 border border-slate-800">
                <div className="text-slate-400">{k}</div>
                <div className="font-mono text-sm text-white mt-0.5">{String(v)}</div>
              </div>
            ))}
          </div>
          {evalRes.triggered_alerts?.length > 0 ? (
            <div className="p-3 rounded bg-rose-950/60 border border-rose-800 text-rose-300">
              Triggered Alerts: {JSON.stringify(evalRes.triggered_alerts)}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-emerald-400">
              <ShieldCheck className="w-4 h-4" /> All active SLOs are healthy.
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => void handleCreateRule(e)}
        className="p-5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-4"
      >
        <h2 className="font-semibold text-white text-sm">Add Alert Rule</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Rule name"
            className="sm:col-span-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
          />
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value)}
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
          >
            <option value="loop_detected">loop_detected</option>
            <option value="error_rate">error_rate</option>
            <option value="p95_latency_ms">p95_latency_ms</option>
            <option value="hourly_cost_usd">hourly_cost_usd</option>
          </select>
          <input
            type="number"
            step="any"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            placeholder="Threshold"
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <input
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="Optional Slack / Discord Webhook URL"
            className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
          >
            <Plus className="w-4 h-4" /> Create Rule
          </button>
        </div>
      </form>

      <div className="rounded-xl bg-slate-900/90 border border-slate-800 divide-y divide-slate-800">
        {rules.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">No alert rules yet.</div>
        ) : (
          rules.map((r) => (
            <div key={r.id} className="p-4 flex items-center justify-between text-sm">
              <div>
                <div className="font-medium text-white">{r.name}</div>
                <div className="text-xs text-slate-400 font-mono">
                  {r.metric} &gt;= {r.threshold}
                </div>
              </div>
              <span className="text-xs px-2 py-1 rounded bg-emerald-500/15 text-emerald-400">
                Active
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
