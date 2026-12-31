function getArg(flag: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

async function main() {
  const endpoint = getArg("--endpoint", "http://127.0.0.1:4000")!;
  const datasetId = getArg("--dataset");
  const promptVersionId = getArg("--prompt-version");
  const name = getArg("--name", `ci-eval-${Date.now()}`)!;
  const minPassRate = Number(getArg("--min-pass-rate", "0.7"));

  if (!datasetId || !promptVersionId) {
    console.error(
      "Usage: npm run eval -- --dataset <uuid> --prompt-version <uuid> [--min-pass-rate 0.7] [--endpoint http://127.0.0.1:4000]"
    );
    process.exit(1);
  }

  console.log(`🧪 Running AgentOps CI Regression Gate against ${endpoint}...`);
  const res = await fetch(`${endpoint}/v1/evals/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      dataset_id: datasetId,
      prompt_version_id: promptVersionId,
      name,
      evaluators: [
        { type: "llm_judge" },
        { type: "latency_under_ms", maxMs: 3000 },
      ],
    }),
  });

  if (!res.ok) {
    console.error(`Eval API failed (${res.status}): ${await res.text()}`);
    process.exit(1);
  }

  const data = (await res.json()) as any;
  const m = data.eval_run.summary_metrics;
  console.table([
    {
      run_id: data.eval_run.id,
      model: m.model_used,
      total_items: m.total_items,
      passed_items: m.passed_items,
      pass_rate: `${(m.pass_rate * 100).toFixed(1)}%`,
      avg_latency_ms: m.avg_latency_ms,
      cost_usd: `$${m.total_cost_usd}`,
    },
  ]);

  if (m.pass_rate < minPassRate) {
    console.error(
      `❌ Regression Gate FAILED: pass_rate ${(m.pass_rate * 100).toFixed(1)}% < threshold ${(minPassRate * 100).toFixed(1)}%`
    );
    process.exit(1);
  }

  console.log("✅ Regression Gate PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
