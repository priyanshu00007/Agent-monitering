import { config } from "../config";
import { calculateCostUsd } from "./pricing";

export interface LlmRunResult {
  outputText: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  costUsd: number;
  mode: "live_api" | "local_simulator";
}

function interpolateTemplate(template: string, input: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = input[key];
    return val !== undefined ? (typeof val === "string" ? val : JSON.stringify(val)) : "";
  });
}

export async function runPromptInference(params: {
  model: string;
  systemPrompt: string;
  userTemplate?: string | null;
  inputData: Record<string, unknown>;
  temperature?: number;
}): Promise<LlmRunResult> {
  const start = performance.now();
  const userMessage = params.userTemplate
    ? interpolateTemplate(params.userTemplate, params.inputData)
    : JSON.stringify(params.inputData);

  if (config.openaiApiKey) {
    const res = await fetch(`${config.openaiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        temperature: params.temperature ?? 0.2,
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: userMessage },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`LLM API error (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as any;
    const outputText = data.choices?.[0]?.message?.content ?? "";
    const promptTokens = data.usage?.prompt_tokens ?? 0;
    const completionTokens = data.usage?.completion_tokens ?? 0;
    const latencyMs = Number((performance.now() - start).toFixed(2));
    const costUsd = calculateCostUsd(params.model, promptTokens, completionTokens);

    return {
      outputText,
      model: params.model,
      promptTokens,
      completionTokens,
      latencyMs,
      costUsd,
      mode: "live_api",
    };
  }

  // Deterministic local simulator when no OPENAI_API_KEY is configured
  await new Promise((r) => setTimeout(r, 40));
  const isStrict = /concise|json|policy|verify|order|accurate/i.test(params.systemPrompt);
  const queryText = String(params.inputData.query ?? userMessage);
  const simulatedOutput = isStrict
    ? `Verified response (${params.model}): Based on policy, ${queryText} — status checked and confirmed.`
    : `Sure! Here is some general info regarding: ${queryText}`;

  const promptTokens = Math.ceil((params.systemPrompt.length + userMessage.length) / 4);
  const completionTokens = Math.ceil(simulatedOutput.length / 4);
  const latencyMs = Number((performance.now() - start).toFixed(2));
  const costUsd = calculateCostUsd(params.model, promptTokens, completionTokens);

  return {
    outputText: simulatedOutput,
    model: params.model,
    promptTokens,
    completionTokens,
    latencyMs,
    costUsd,
    mode: "local_simulator",
  };
}
