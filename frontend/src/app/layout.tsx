import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/Sidebar";

export const metadata: Metadata = {
  title: "AgentOps — AI Agent Monitoring & LLMOps",
  description: "Distributed tracing, evaluation, replay, and FinOps for AI agents",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen antialiased">
        <Sidebar />
        <main className="flex-1 p-6 md:p-8 overflow-x-hidden">{children}</main>
      </body>
    </html>
  );
}
