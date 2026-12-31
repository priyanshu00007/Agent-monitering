"use client";

import { useMemo } from "react";
import { parseUtcMs, SpanRecord } from "@/lib/api";

interface Props {
  spans: SpanRecord[];
  selectedSpanId?: string;
  onSelectSpan: (span: SpanRecord) => void;
}

const NODE_STROKE: Record<string, string> = {
  agent: "#6366f1",
  llm: "#0ea5e9",
  tool: "#f59e0b",
  retriever: "#10b981",
  guardrail: "#f43f5e",
};

export function AgentDag({ spans, selectedSpanId, onSelectSpan }: Props) {
  const layout = useMemo(() => {
    if (spans.length === 0) return { nodes: [], edges: [], width: 600, height: 180, nodeW: 170, nodeH: 52 };

    const ids = new Set(spans.map((s) => s.span_id));
    const byParent = new Map<string | null, SpanRecord[]>();
    for (const s of spans) {
      const p = s.parent_span_id && ids.has(s.parent_span_id) ? s.parent_span_id : null;
      const arr = byParent.get(p) ?? [];
      arr.push(s);
      byParent.set(p, arr);
    }

    const levels: SpanRecord[][] = [];
    function walk(parentId: string | null, depth: number) {
      const children = (byParent.get(parentId) ?? []).sort(
        (a, b) => parseUtcMs(a.start_time) - parseUtcMs(b.start_time)
      );
      for (const c of children) {
        if (!levels[depth]) levels[depth] = [];
        levels[depth].push(c);
        walk(c.span_id, depth + 1);
      }
    }
    walk(null, 0);

    const nodeW = 170;
    const nodeH = 52;
    const colGap = 40;
    const rowGap = 44;

    const coords = new Map<string, { x: number; y: number; span: SpanRecord }>();
    let maxCols = 1;

    levels.forEach((row, rIdx) => {
      maxCols = Math.max(maxCols, row.length);
      row.forEach((span, cIdx) => {
        coords.set(span.span_id, {
          x: 20 + cIdx * (nodeW + colGap),
          y: 20 + rIdx * (nodeH + rowGap),
          span,
        });
      });
    });

    const edges: Array<{ x1: number; y1: number; x2: number; y2: number; isError: boolean }> = [];
    for (const s of spans) {
      if (s.parent_span_id && coords.has(s.parent_span_id) && coords.has(s.span_id)) {
        const p = coords.get(s.parent_span_id)!;
        const c = coords.get(s.span_id)!;
        edges.push({
          x1: p.x + nodeW / 2,
          y1: p.y + nodeH,
          x2: c.x + nodeW / 2,
          y2: c.y,
          isError: s.status === "error" || s.status === "loop_detected",
        });
      }
    }

    return {
      nodes: Array.from(coords.values()),
      edges,
      width: Math.max(520, maxCols * (nodeW + colGap) + 20),
      height: Math.max(160, levels.length * (nodeH + rowGap) + 20),
      nodeW,
      nodeH,
    };
  }, [spans]);

  return (
    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-4 space-y-2">
      <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
        Multi-Agent Execution Graph (DAG)
      </div>
      <div className="overflow-x-auto bg-slate-950/70 rounded-lg border border-slate-800/80">
        <svg width={layout.width} height={layout.height} className="block">
          {layout.edges.map((e, idx) => (
            <path
              key={idx}
              d={`M ${e.x1} ${e.y1} C ${e.x1} ${(e.y1 + e.y2) / 2}, ${e.x2} ${(e.y1 + e.y2) / 2}, ${e.x2} ${e.y2}`}
              fill="none"
              stroke={e.isError ? "#f43f5e" : "#475569"}
              strokeWidth={1.8}
            />
          ))}
          {layout.nodes.map(({ x, y, span }) => {
            const isSel = span.span_id === selectedSpanId;
            const isErr = span.status === "error" || span.status === "loop_detected";
            const stroke = isErr
              ? "#f43f5e"
              : NODE_STROKE[span.span_type] ?? "#64748b";

            return (
              <g
                key={span.span_id}
                onClick={() => onSelectSpan(span)}
                className="cursor-pointer"
              >
                <rect
                  x={x}
                  y={y}
                  width={layout.nodeW}
                  height={layout.nodeH}
                  rx={8}
                  fill={isSel ? "#1e1b4b" : "#0f172a"}
                  stroke={stroke}
                  strokeWidth={isSel ? 2.5 : 1.4}
                />
                <text x={x + 10} y={y + 20} fill="#f8fafc" fontSize="11" fontWeight="600">
                  {span.name.slice(0, 20)}
                </text>
                <text x={x + 10} y={y + 38} fill="#94a3b8" fontSize="10">
                  {span.span_type} · {span.duration_ms.toFixed(0)}ms
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
