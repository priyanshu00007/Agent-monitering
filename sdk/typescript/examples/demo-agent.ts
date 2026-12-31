import { AgentOpsClient } from "../src";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const agentops = new AgentOpsClient({
  apiKey: "ao_dev_local_key",
  endpoint: "http://127.0.0.1:4000",
  debug: true,
});

// Fake OpenAI-compatible client to showcase 1-line wrapOpenAI()
const mockOpenAI = agentops.wrapOpenAI({
  chat: {
    completions: {
      create: async (params: { model: string; messages: Array<{ role: string; content: string }> }) => {
        await sleep(220);
        return {
          id: "chatcmpl-demo",
          model: params.model,
          choices: [
            {
              message: {
                role: "assistant",
                content: "Order #ORD-9942 is out for delivery and arrives tomorrow by 5 PM.",
              },
            },
          ],
          usage: {
            prompt_tokens: 940,
            completion_tokens: 185,
            total_tokens: 1125,
            prompt_tokens_details: { cached_tokens: 400 },
          },
        };
      },
    },
  },
});

async function runHealthySupportWorkflow() {
  return agentops.observe(
    {
      name: "support_coordinator_agent",
      spanType: "agent",
      sessionId: "sess_customer_881",
      userId: "usr_priyanshu",
      input: { query: "Where is my order #ORD-9942? Email me at priyanshu@example.com" },
    },
    async (agentSpan) => {
      // Step 1: RAG Retrieval
      const docs = await agentops.observe(
        {
          name: "pinecone_policy_retriever",
          spanType: "retriever",
          input: { query: "shipping delay policy", topK: 3 },
          attributes: { vector_db: "pgvector", index: "support_kb_v2" },
        },
        async (retSpan) => {
          await sleep(85);
          const retrieved = [
            { chunkId: "doc_12", score: 0.91, text: "Express orders deliver within 48h." },
            { chunkId: "doc_44", score: 0.84, text: "Delayed shipments qualify for $10 credit." },
          ];
          retSpan.setAttribute("top_similarity_score", 0.91);
          return retrieved;
        }
      );

      // Step 2: Planner LLM (manual span)
      await agentops.observe(
        {
          name: "planner_reasoning",
          spanType: "llm",
          provider: "anthropic",
          model: "claude-3-5-sonnet",
          input: { goal: "Resolve order status inquiry", docsCount: docs.length },
        },
        async (llmSpan) => {
          await sleep(310);
          llmSpan.setUsage({ promptTokens: 1450, completionTokens: 120, cachedTokens: 800 });
          return { nextTool: "order_lookup_api", orderId: "ORD-9942" };
        }
      );

      // Step 3: Tool Call with Transient Failure + Automatic Retry Recovery
      const orderStatus = await agentops.withRetry(
        {
          name: "order_lookup_api",
          spanType: "tool",
          maxRetries: 2,
          backoffMs: 100,
          input: { orderId: "ORD-9942" },
        },
        async (attempt) => {
          await sleep(90);
          if (attempt === 0) {
            throw new Error("503 Service Unavailable: upstream shipping API timeout");
          }
          return { orderId: "ORD-9942", carrier: "BlueDart", status: "OUT_FOR_DELIVERY" };
        }
      );

      // Step 4: Final Response via auto-instrumented OpenAI wrapper
      const completion = await mockOpenAI.chat.completions.create({
        model: "gpt-4o",
        messages: [
          { role: "system", content: "You are a helpful support assistant." },
          { role: "user", content: `Summarize status: ${JSON.stringify(orderStatus)}` },
        ],
      });

      const finalAnswer = completion.choices[0].message.content;
      agentSpan.setOutput({ answer: finalAnswer });
      return finalAnswer;
    }
  );
}

async function runInfiniteLoopIncident() {
  try {
    await agentops.observe(
      {
        name: "inventory_reconciler_agent",
        spanType: "agent",
        sessionId: "sess_incident_404",
        userId: "system_cron",
        input: { task: "Sync warehouse SKU-778" },
      },
      async () => {
        // Simulate an agent stuck calling the exact same failing tool 5 times
        for (let step = 1; step <= 5; step++) {
          await agentops.observe(
            {
              name: "broken_inventory_sync_tool",
              spanType: "tool",
              input: { sku: "SKU-778", attempt: step },
            },
            async (toolSpan) => {
              await sleep(60);
              toolSpan.setAttribute("step", step);
              if (step === 5) {
                throw new Error("Max iterations reached: inventory lock timeout");
              }
              return { ok: false, reason: "LOCKED_RETRY_LATER" };
            }
          );
        }
      }
    );
  } catch (err) {
    console.log("Expected agent failure captured:", (err as Error).message);
  }
}

async function main() {
  console.log("🤖 Running Multi-Agent Workflows with AgentOps SDK...\n");

  const trace1 = await runHealthySupportWorkflow();
  console.log("Trace 1 Output:", trace1);

  await runInfiniteLoopIncident();

  await agentops.shutdown();
  console.log("\n✅ All traces flushed to AgentOps!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
