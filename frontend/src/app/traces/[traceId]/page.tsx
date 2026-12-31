"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BookmarkPlus, Play, ShieldAlert, Sparkles } from "lucide-react";
import { AgentDag } from "@/components/AgentDag";
import { apiFetch, GuardrailEvent, parseUtcMs, prettyJson, SpanRecord } from "@/lib/api";

interface WaterfallNode {
  span: SpanRecord;
  depth: number;
}

const SPAN_COLORS: Record<string, string> = {
  agent: "bg-indigo-500",
  llm: "bg-sky-500",
  tool: "bg-amber-500",
  retriever: "bg-emerald-500",
  guardrail: "bg-rose-500",
};

export default function TraceDetailPage() {
  const params = useParams<{ traceId: string }>();
  const traceId = params.traceId;

  const [spans, setSpans] = useState<SpanRecord[]>([]);
  const [guardrails, setGuardrails] = useState<GuardrailEvent[]>([]);
  const [selectedSpan, setSelectedSpan] = useState<SpanRecord | null>(null);
  const [datasets, setDatasets] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState("");
  const [promoteMsg, setPromoteMsg] = useState<string | null>(null);

  const [replayModel, setReplayModel] = useState("claude-3-5-sonnet");
  const [replayPrompt, setReplayPrompt] = useState(
    "Be concise, verify policy, and avoid infinite tool loops."
  );
  const [mockTools, setMockTools] = useState(true);
  const [replaying, setReplaying] = useState(false);
  const [replayResult, setReplayResult] = useState<any>(null);

  useEffect(() => {
    async function load() {
      const [traceRes, dsRes] = await Promise.all([
        apiFetch<{ spans: SpanRecord[]; guardrail_events: GuardrailEvent[] }>(
          `/v1/traces/${traceId}`
        ),
        apiFetch<{ datasets: Array<{ id: string; name: string }> }>("/v1/datasets"),
      ]);
      setSpans(traceRes.spans ?? []);
      setGuardrails(traceRes.guardrail_events ?? []);
      if (traceRes.spans?.length) setSelectedSpan(traceRes.spans[0]);
      setDatasets(dsRes.datasets ?? []);
      if (dsRes.datasets?.length) setSelectedDatasetId(dsRes.datasets[0].id);
    }
    if (traceId) void load();
  }, [traceId]);

  const { nodes, traceStartMs, traceTotalMs } = useMemo(() => {
    if (spans.length === 0) {
      return { nodes: [] as WaterfallNode[], traceStartMs: 0, traceTotalMs: 1 };
    }

    const minStart = Math.min(...spans.map((s) => parseUtcMs(s.start_time)));
    const maxEnd = Math.max(...spans.map((s) => parseUtcMs(s.end_time)));
    const total = Math.max(1, maxEnd - minStart);

    const byParent = new Map<string | null, SpanRecord[]>();
    const ids = new Set(spans.map((s) => s.span_id));

    for (const s of spans) {
      const key = s.parent_span_id && ids.has(s.parent_span_id) ? s.parent_span_id : null;
      const arr = byParent.get(key) ?? [];
      arr.push(s);
      byParent.set(key, arr);
    }

    const flat: WaterfallNode[] = [];
    function dfs(parentId: string | null, depth: number) {
      const children = byParent.get(parentId) ?? [];
      children.sort((a, b) => parseUtcMs(a.start_time) - parseUtcMs(b.start_time));
      for (const child of children) {
        flat.push({ span: child, depth });
        dfs(child.span_id, depth + 1);
      }
    }
    dfs(null, 0);

    return { nodes: flat, traceStartMs: minStart, traceTotalMs: total };
  }, [spans]);

  async function handlePromoteToDataset() {
    if (!selectedDatasetId) return;
    setPromoteMsg(null);
    await apiFetch(`/v1/datasets/${selectedDatasetId}/from-trace/${traceId}`, {
      method: "POST",
    });
    setPromoteMsg("Trace promoted to Golden Dataset!");
  }

  async function handleReplay() {
    setReplaying(true);
    setReplayResult(null);
    try {
      const res = await apiFetch<any>(`/v1/traces/${traceId}/replay`, {
        method: "POST",
        body: JSON.stringify({
          span_id: selectedSpan?.span_id,
          override_model: replayModel,
          override_system_prompt: replayPrompt,
          mock_tools: mockTools,
        }),
      });
      setReplayResult(res);
    } finally {
      setReplaying(false);
    }
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="text-xs text-slate-400 uppercase font-semibold">Trace Inspector</div>
            <h1 className="text-xl font-bold font-mono text-white">{traceId}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {datasets.length > 0 && (
            <>
              <select
                value={selectedDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200"
              >
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => void handlePromoteToDataset()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
              >
                <BookmarkPlus className="w-4 h-4" />
                Promote to Dataset
              </button>
            </>
          )}
        </div>
      </div>

      {promoteMsg && (
        <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-700 text-emerald-300 text-xs">
          {promoteMsg}
        </div>
      )}

      {guardrails.length > 0 && (
        <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-800/80 space-y-2">
          <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
            <ShieldAlert className="w-4 h-4" />
            Guardrail Events Detected ({guardrails.length})
          </div>
          <div className="grid gap-2">
            {guardrails.map((g) => (
              <div
                key={g.event_id}
                className="flex flex-wrap items-center justify-between text-xs bg-slate-950/60 px-3 py-2 rounded-lg border border-rose-900/50"
              >
                <div>
                  <span className="font-mono font-semibold text-amber-300 mr-2">
                    [{g.rule_type}]
                  </span>
                  <span className="text-slate-200">{g.details}</span>
                </div>
                <span className="uppercase text-[10px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300">
                  {g.severity}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <AgentDag
        spans={spans}
        selectedSpanId={selectedSpan?.span_id}
        onSelectSpan={setSelectedSpan}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-white text-sm">
              Execution Waterfall ({spans.length} spans · {traceTotalMs.toFixed(0)}ms)
            </h2>
          </div>

          <div className="space-y-1.5">
            {nodes.map(({ span, depth }) => {
              const offsetPct = Math.max(
                0,
                ((parseUtcMs(span.start_time) - traceStartMs) / traceTotalMs) * 100
              );
              const widthPct = Math.max(
                2,
                Math.min(100 - offsetPct, (span.duration_ms / traceTotalMs) * 100)
              );
              const isSelected = selectedSpan?.span_id === span.span_id;
              const barColor =
                span.status === "error" || span.status === "loop_detected"
                  ? "bg-rose-500"
                  : SPAN_COLORS[span.span_type] ?? "bg-slate-500";

              return (
                <button
                  key={span.span_id}
                  onClick={() => setSelectedSpan(span)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                    isSelected
                      ? "bg-indigo-950/50 border-indigo-500"
                      : "bg-slate-950/60 border-slate-800/80 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <div
                      className="flex items-center gap-2 font-medium text-slate-200 truncate"
                      style={{ paddingLeft: `${depth * 16}px` }}
                    >
                      <span className={`w-2 h-2 rounded-full shrink-0 ${barColor}`} />
                      <span className="truncate">{span.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                        {span.span_type}
                      </span>
                      {span.retry_count > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                          {span.retry_count} retry
                        </span>
                      )}
                      {span.status === "loop_detected" && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                          LOOP
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-slate-400 shrink-0 ml-2">
                      {span.duration_ms.toFixed(0)}ms
                    </span>
                  </div>

                  <div className="w-full h-2 bg-slate-900 rounded-full relative overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ marginLeft: `${offsetPct}%`, width: `${widthPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-4">
          {selectedSpan ? (
            <>
              <div className="flex items-start justify-between border-b border-slate-800 pb-3">
                <div>
                  <div className="text-xs text-slate-400 font-mono">{selectedSpan.span_id}</div>
                  <h3 className="font-semibold text-white">{selectedSpan.name}</h3>
                </div>
                <span className="text-xs px-2 py-1 rounded bg-slate-800 text-slate-200">
                  {selectedSpan.status}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">Model</div>
                  <div className="font-medium text-white mt-0.5">
                    {selectedSpan.model ?? "—"}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">Tokens</div>
                  <div className="font-medium text-white mt-0.5">
                    {selectedSpan.total_tokens}{" "}
                    <span className="text-slate-500">({selectedSpan.cached_tokens} cached)</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-slate-400">Cost</div>
                  <div className="font-mono text-emerald-400 mt-0.5">
                    ${Number(selectedSpan.cost_usd).toFixed(6)}
                  </div>
                </div>
              </div>

              {selectedSpan.error_message && (
                <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800 text-xs text-rose-300 font-mono">
                  {selectedSpan.error_type}: {selectedSpan.error_message}
                </div>
              )}

              <div>
                <div className="text-xs font-semibold text-slate-400 mb-1">Input Payload</div>
                <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300 overflow-x-auto max-h-44">
                  {prettyJson(selectedSpan.input_json)}
                </pre>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-400 mb-1">Output Payload</div>
                <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-300 overflow-x-auto max-h-44">
                  {prettyJson(selectedSpan.output_json)}
                </pre>
              </div>
            </>
          ) : (
            <div className="text-sm text-slate-500">Select a span to inspect payloads.</div>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-slate-900/90 border border-indigo-500/30 p-5 space-y-4">
        <div className="flex items-center gap-2 text-indigo-300 font-semibold">
          <Sparkles className="w-4 h-4" />
          Time-Travel Trace Replay Sandbox
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">Override Model</label>
            <select
              value={replayModel}
              onChange={(e) => setReplayModel(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
            >
              <option value="gpt-4o">gpt-4o</option>
              <option value="gpt-4o-mini">gpt-4o-mini</option>
              <option value="claude-3-5-sonnet">claude-3-5-sonnet</option>
              <option value="gemini-2.5-pro">gemini-2.5-pro</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Override System Prompt</label>
            <input
              value={replayPrompt}
              onChange={(e) => setReplayPrompt(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-sm text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={mockTools}
              onChange={(e) => setMockTools(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950"
            />
            Deterministically mock recorded tool responses
          </label>
          <button
            onClick={() => void handleReplay()}
            disabled={replaying}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-sm font-medium text-white disabled:opacity-50"
          >
            <Play className="w-4 h-4" />
            {replaying ? "Replaying..." : "Run Time-Travel Replay"}
          </button>
        </div>

        {replayResult && (
          <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-emerald-400 font-semibold">
                Replayed Trace:{" "}
                <Link
                  href={`/traces/${replayResult.replay_trace_id}`}
                  className="underline font-mono"
                >
                  {replayResult.replay_trace_id}
                </Link>
              </span>
              <span className="text-slate-400">
                {replayResult.model_used} · {replayResult.latency_ms}ms · ${replayResult.cost_usd}
              </span>
            </div>
            <div className="text-slate-300 bg-slate-900 p-3 rounded border border-slate-800">
              {replayResult.replayed_output}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
