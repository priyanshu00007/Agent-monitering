import fs from "node:fs/promises";
import path from "node:path";
import { AgentOpsClient } from "../src";

const MODEL = process.env.MODEL ?? "llama3.2";
const LLM_URL = process.env.LLM_URL ?? "http://127.0.0.1:11434/v1/chat/completions";
const LLM_API_KEY = process.env.LLM_API_KEY ?? "ollama";

const agentops = new AgentOpsClient({
  apiKey: "ao_dev_local_key",
  endpoint: "http://127.0.0.1:4000",
  debug: true,
});

async function callRealModel(messages: Array<{ role: string; content: string }>) {
  return agentops.observe(
    {
      name: `llm.${MODEL}`,
      spanType: "llm",
      provider: LLM_URL.includes("11434") ? "ollama" : "openai-compatible",
      model: MODEL,
      input: { messages },
    },
    async (span) => {
      const res = await fetch(LLM_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${LLM_API_KEY}`,
        },
        body: JSON.stringify({ model: MODEL, messages, temperature: 0.2 }),
      });

      if (!res.ok) {
        throw new Error(`Model API ${res.status}: ${await res.text()}`);
      }

      const data = (await res.json()) as any;
      span.setUsage({
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
        totalTokens: data.usage?.total_tokens ?? 0,
      });

      const reply = data.choices?.[0]?.message?.content ?? "";
      span.setOutput({ reply });
      return reply;
    }
  );
}

async function runCodeReviewAgent(targetFile: string) {
  return agentops.observe(
    {
      name: "code_review_copilot_agent",
      spanType: "agent",
      sessionId: "ide_review_01",
      input: { targetFile, model: MODEL },
    },
    async (agentSpan) => {
      // Tool 1: Read actual source file
      const fileContent = await agentops.observe(
        {
          name: "read_source_file_tool",
          spanType: "tool",
          input: { file: targetFile },
        },
        async () => {
          const abs = path.resolve(process.cwd(), targetFile);
          const content = await fs.readFile(abs, "utf8");
          return content.slice(0, 2500);
        }
      );

      // LLM Call: Real Ollama / OpenAI / Groq model reviews the file
      const review = await callRealModel([
        {
          role: "system",
          content: "You are a concise senior TypeScript code reviewer. List 3 brief improvements.",
        },
        {
          role: "user",
          content: `Review this file (${targetFile}):\n\n${fileContent}`,
        },
      ]);

      agentSpan.setOutput({ review });
      return review;
    }
  );
}

async function main() {
  console.log(`🤖 Running Real Coding Agent with model="${MODEL}" (${LLM_URL})...\n`);
  const review = await runCodeReviewAgent("../../backend/src/services/pricing.ts");
  console.log("\n📝 Model Review Output:\n", review);
  await agentops.shutdown();
}

main().catch(async (err) => {
  console.error(err);
  await agentops.shutdown();
  process.exit(1);
});
