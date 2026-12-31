"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, KeyRound, Plus, RotateCcw, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function SettingsPage() {
  const [keys, setKeys] = useState<any[]>([]);
  const [name, setName] = useState("Production Agent Key");
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  async function loadKeys() {
    const res = await apiFetch<{ keys: any[] }>("/v1/keys");
    setKeys(res.keys ?? []);
  }

  useEffect(() => {
    void loadKeys();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch<{ plaintext_secret: string }>("/v1/keys", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    setNewSecret(res.plaintext_secret);
    await loadKeys();
  }

  async function handleRevoke(id: string) {
    await apiFetch(`/v1/keys/${id}`, { method: "DELETE" });
    await loadKeys();
  }

  async function handleReset(scope: "telemetry" | "evals" | "all", label: string) {
    if (!window.confirm(`Are you sure you want to reset ${label}?`)) return;
    setResetting(true);
    setResetMsg(null);
    try {
      const res = await apiFetch<{ cleared: string[] }>("/v1/admin/reset", {
        method: "POST",
        body: JSON.stringify({ scope }),
      });
      setResetMsg(`Reset complete! Cleared: ${res.cleared.join(", ")}`);
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-white">Project & API Keys</h1>
        <p className="text-sm text-slate-400">
          Manage ingestion API keys and reset telemetry tokens, costs, or test data.
        </p>
      </div>

      {/* API Keys Section */}
      <div className="space-y-4">
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="p-5 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-wrap gap-3"
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Key label (e.g. prod-worker)"
            className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
          >
            <Plus className="w-4 h-4" /> Generate API Key
          </button>
        </form>

        {newSecret && (
          <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-700 text-xs space-y-1">
            <div className="font-semibold text-emerald-300">
              Copy your new API key now (it won’t be shown again):
            </div>
            <div className="font-mono text-sm text-white select-all">{newSecret}</div>
          </div>
        )}

        <div className="rounded-xl bg-slate-900/90 border border-slate-800 divide-y divide-slate-800">
          {keys.map((k) => (
            <div key={k.id} className="p-4 flex items-center justify-between text-sm">
              <div className="flex items-center gap-3">
                <KeyRound className="w-4 h-4 text-slate-400" />
                <div>
                  <div className="font-medium text-white">{k.name}</div>
                  <div className="text-xs font-mono text-slate-400">{k.key_prefix}...</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`text-xs px-2 py-0.5 rounded ${
                    k.is_active
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-slate-800 text-slate-500"
                  }`}
                >
                  {k.is_active ? "Active" : "Revoked"}
                </span>
                {k.is_active && (
                  <button
                    onClick={() => void handleRevoke(k.id)}
                    className="p-1.5 rounded hover:bg-rose-950 text-rose-400"
                    title="Revoke key"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Reset Metrics / Tokens / Data */}
      <div className="p-5 rounded-xl bg-rose-950/20 border border-rose-900/60 space-y-4">
        <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
          <AlertTriangle className="w-4 h-4" />
          Reset Metrics, Tokens & Data
        </div>
        <p className="text-xs text-slate-400">
          Clear traces, token counters, USD costs, and loop incidents back to zero (your API keys remain active).
        </p>

        {resetMsg && (
          <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-700 text-emerald-300 text-xs">
            {resetMsg}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            disabled={resetting}
            onClick={() => void handleReset("telemetry", "all traces, tokens, costs, and guardrails")}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-600/90 hover:bg-amber-500 text-xs font-medium text-white disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Traces, Tokens & Cost
          </button>

          <button
            disabled={resetting}
            onClick={() => void handleReset("evals", "all evaluation runs and results")}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Eval Runs
          </button>

          <button
            disabled={resetting}
            onClick={() => void handleReset("all", "EVERYTHING (traces, tokens, prompts, datasets, evals, alerts)")}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-xs font-medium text-white disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Full Reset (Keep API Keys)
          </button>
        </div>
      </div>
    </div>
  );
}
