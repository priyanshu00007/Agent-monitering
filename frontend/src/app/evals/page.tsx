"use client";

import { useEffect, useState } from "react";
import { GitCompare, Play, Plus } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function EvalsPage() {
  const [prompts, setPrompts] = useState<any[]>([]);
  const [datasets, setDatasets] = useState<any[]>([]);
  const [evalRuns, setEvalRuns] = useState<any[]>([]);

  // Create Prompt state
  const [slug, setSlug] = useState("support_agent");
  const [model, setModel] = useState("gpt-4o");
  const [sysPrompt, setSysPrompt] = useState(
    "Be concise, accurate, and verify order policy status."
  );

  // Run Eval state
  const [evalName, setEvalName] = useState("regression-check");
  const [datasetId, setDatasetId] = useState("");
  const [promptVersionId, setPromptVersionId] = useState("");
  const [runningEval, setRunningEval] = useState(false);

  // Compare state
  const [runA, setRunA] = useState("");
  const [runB, setRunB] = useState("");
  const [comparison, setComparison] = useState<any>(null);

  async function loadAll() {
    const [pRes, dRes, eRes] = await Promise.all([
      apiFetch<{ prompts: any[] }>("/v1/prompts"),
      apiFetch<{ datasets: any[] }>("/v1/datasets"),
      apiFetch<{ eval_runs: any[] }>("/v1/evals"),
    ]);
    setPrompts(pRes.prompts ?? []);
    setDatasets(dRes.datasets ?? []);
    setEvalRuns(eRes.eval_runs ?? []);

    if (!datasetId && dRes.datasets?.length) setDatasetId(dRes.datasets[0].id);
    if (!promptVersionId && pRes.prompts?.[0]?.versions?.[0]?.id) {
      setPromptVersionId(pRes.prompts[0].versions[0].id);
    }
    if (!runA && eRes.eval_runs?.length >= 2) {
      setRunA(eRes.eval_runs[1].id);
      setRunB(eRes.eval_runs[0].id);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleCreatePrompt(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/v1/prompts", {
      method: "POST",
      body: JSON.stringify({
        slug,
        model,
        system_prompt: sysPrompt,
        user_template: "{{query}}",
        environment_tag: "staging",
      }),
    });
    await loadAll();
  }

  async function handleRunEval(e: React.FormEvent) {
    e.preventDefault();
    if (!datasetId || !promptVersionId) return;
    setRunningEval(true);
    try {
      await apiFetch("/v1/evals/run", {
        method: "POST",
        body: JSON.stringify({
          dataset_id: datasetId,
          prompt_version_id: promptVersionId,
          name: evalName,
          evaluators: [
            { type: "contains_keywords", keywords: ["policy"] },
            { type: "llm_judge" },
            { type: "latency_under_ms", maxMs: 3000 },
          ],
        }),
      });
      await loadAll();
    } finally {
      setRunningEval(false);
    }
  }

  async function handleCompare() {
    if (!runA || !runB) return;
    const res = await apiFetch<any>(`/v1/evals/compare?runA=${runA}&runB=${runB}`);
    setComparison(res);
  }

  const allVersions = prompts.flatMap((p) =>
    (p.versions ?? []).map((v: any) => ({
      id: v.id,
      label: `${p.slug} v${v.version_number} (${v.model})`,
    }))
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-white">Prompts, Datasets & Evaluations</h1>
        <p className="text-sm text-slate-400">
          Version system prompts, run automated LLM-as-a-judge suites, and diff A/B model versions.
        </p>
      </div>

      {/* Create Prompt Version + Run Evaluation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={(e) => void handleCreatePrompt(e)}
          className="p-5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3"
        >
          <h2 className="font-semibold text-white text-sm">Create / Bump Prompt Version</h2>
          <div className="grid grid-cols-2 gap-3">
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="Prompt slug"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
            />
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
            >
              <option value="gpt-4o">gpt-4o</option>
              <option value="gpt-4o-mini">gpt-4o-mini</option>
              <option value="claude-3-5-sonnet">claude-3-5-sonnet</option>
            </select>
          </div>
          <textarea
            value={sysPrompt}
            onChange={(e) => setSysPrompt(e.target.value)}
            rows={3}
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
          >
            <Plus className="w-4 h-4" /> Save New Prompt Version
          </button>
        </form>

        <form
          onSubmit={(e) => void handleRunEval(e)}
          className="p-5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3"
        >
          <h2 className="font-semibold text-white text-sm">Run Evaluation Suite</h2>
          <input
            value={evalName}
            onChange={(e) => setEvalName(e.target.value)}
            placeholder="Eval run name"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={datasetId}
              onChange={(e) => setDatasetId(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.item_count} items)
                </option>
              ))}
            </select>
            <select
              value={promptVersionId}
              onChange={(e) => setPromptVersionId(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
            >
              {allVersions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={runningEval || !datasetId || !promptVersionId}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            {runningEval ? "Running Evals..." : "Execute Eval Run"}
          </button>
        </form>
      </div>

      {/* Eval Runs History */}
      <div className="rounded-xl bg-slate-900/90 border border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 font-semibold text-white text-sm">
          Evaluation Runs ({evalRuns.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-950/70 text-slate-400 text-xs uppercase">
              <tr>
                <th className="px-5 py-3">Run Name</th>
                <th className="px-5 py-3">Prompt / Model</th>
                <th className="px-5 py-3">Dataset</th>
                <th className="px-5 py-3">Pass Rate</th>
                <th className="px-5 py-3">Avg Latency</th>
                <th className="px-5 py-3">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {evalRuns.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3 font-medium text-white">{r.name}</td>
                  <td className="px-5 py-3 text-slate-300 text-xs">
                    {r.prompt_slug} v{r.version_number} ({r.summary_metrics?.model_used ?? r.prompt_model})
                  </td>
                  <td className="px-5 py-3 text-slate-400 text-xs">{r.dataset_name}</td>
                  <td className="px-5 py-3">
                    <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-xs font-mono">
                      {((r.summary_metrics?.pass_rate ?? 0) * 100).toFixed(0)}%
                    </span>
                  </td>
                  <td className="px-5 py-3 text-slate-300 text-xs">
                    {r.summary_metrics?.avg_latency_ms ?? 0} ms
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-emerald-400">
                    ${r.summary_metrics?.total_cost_usd ?? 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* A/B Version Comparison */}
      <div className="p-5 rounded-xl bg-slate-900/90 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-semibold text-white text-sm">
            <GitCompare className="w-4 h-4 text-indigo-400" />
            Side-by-Side A/B Version Comparison
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={runA}
              onChange={(e) => setRunA(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
            >
              {evalRuns.map((r) => (
                <option key={r.id} value={r.id}>
                  Run A: {r.name}
                </option>
              ))}
            </select>
            <select
              value={runB}
              onChange={(e) => setRunB(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
            >
              {evalRuns.map((r) => (
                <option key={r.id} value={r.id}>
                  Run B: {r.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => void handleCompare()}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
            >
              Compare
            </button>
          </div>
        </div>

        {comparison && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-4 text-xs bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span>
                Pass Rate Delta:{" "}
                <strong className="text-emerald-400">
                  {(comparison.summary.pass_rate_delta * 100).toFixed(1)}%
                </strong>
              </span>
              <span className="text-emerald-400">
                Improvements: {comparison.summary.improvements_count}
              </span>
              <span className="text-rose-400">
                Regressions: {comparison.summary.regressions_count}
              </span>
            </div>

            <div className="space-y-2">
              {comparison.comparisons.map((c: any) => (
                <div
                  key={c.dataset_item_id}
                  className="p-3 rounded-lg bg-slate-950 border border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs"
                >
                  <div>
                    <div className="text-slate-400 mb-1">
                      Run A ({c.run_a_passed ? "✅ PASS" : "❌ FAIL"} · {c.run_a_latency_ms}ms)
                    </div>
                    <div className="text-slate-300 bg-slate-900 p-2 rounded">
                      {c.run_a_output?.text}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400 mb-1">
                      Run B ({c.run_b_passed ? "✅ PASS" : "❌ FAIL"} · {c.run_b_latency_ms}ms)
                    </div>
                    <div className="text-slate-200 bg-slate-900 p-2 rounded">
                      {c.run_b_output?.text}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
