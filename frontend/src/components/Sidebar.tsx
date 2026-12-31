"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BellRing,
  FlaskConical,
  KeyRound,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Traces & FinOps", icon: Activity },
  { href: "/chat", label: "Agent Chat", icon: MessageSquare },
  { href: "/evals", label: "Prompts & Evals", icon: FlaskConical },
  { href: "/alerts", label: "Guardrails & Alerts", icon: BellRing },
  { href: "/settings", label: "API Keys", icon: KeyRound },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-64 shrink-0 border-r border-slate-800 bg-slate-950/80 flex flex-col justify-between min-h-screen p-4">
      <div>
        <div className="flex items-center gap-2.5 px-2 py-3 mb-6">
          <div className="h-8 w-8 rounded-lg bg-indigo-600 flex items-center justify-center text-white font-bold">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="font-semibold text-white tracking-tight">AgentOps</div>
            <div className="text-[11px] text-slate-400">AI Agent Observability</div>
          </div>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/" || pathname.startsWith("/traces")
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/30"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-800 pt-4 px-2 text-xs text-slate-500 space-y-1">
        <div className="flex items-center gap-2 text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          ClickHouse + Redis Active
        </div>
        <div>100% TypeScript Stack</div>
      </div>
    </aside>
  );
}
