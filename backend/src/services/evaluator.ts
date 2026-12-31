import { config } from "../config";

export interface EvalCriterion {
  type:
    | "contains_keywords"
    | "json_valid"
    | "latency_under_ms"
    | "tool_trajectory_match"
    | "llm_judge";
  keywords?: string[];
  maxMs?: number;
  rubric?: string;
}

export interface EvalScoreOutput {
  scores: Record<string, number>;
  passed: boolean;
  reasoning: string;
}

async function runLlmJudge(params: {
  input: unknown;
  expected: unknown;
  actual: string;
  rubric: string;
}): Promise<{ score: number; reasoning: string }> {
  if (config.openaiApiKey) {
    const res = await fetch(`${config.openaiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      body: JSON.stringify({
        model: config.judgeModel,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'You are an AI evaluation judge. Score the actual output from 0.0 to 1.0 based on the rubric and expected answer. Return JSON: {"score": number, "reasoning": string}.',
          },
          {
            role: "user",
            content: JSON.stringify(params),
          },
        ],
      }),
    });

    if (res.ok) {
      const json = (await res.json()) as any;
      const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? "{}");
      return {
        score: Number(parsed.score ?? 0),
        reasoning: String(parsed.reasoning ?? "Judged by LLM"),
      };
    }
  }

  // Local semantic-overlap heuristic fallback when no OPENAI_API_KEY is set
  const expectedStr = JSON.stringify(params.expected ?? "").toLowerCase();
  const actualLower = params.actual.toLowerCase();
  const expectedWords = expectedStr
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);

  if (expectedWords.length === 0) {
    const nonEmpty = actualLower.trim().length > 10;
    return {
      score: nonEmpty ? 0.85 : 0.2,
      reasoning: nonEmpty
        ? "Heuristic judge: coherent non-empty response"
        : "Heuristic judge: response too short",
    };
  }

  const hits = expectedWords.filter((w) => actualLower.includes(w)).length;
  const overlap = hits / expectedWords.length;
  const score = Number(Math.min(1, 0.35 + overlap * 0.65).toFixed(2));
  return {
    score,
    reasoning: `Heuristic judge: ${hits}/${expectedWords.length} key concepts matched against expected output`,
  };
}

export async function evaluateOutput(params: {
  evaluators: EvalCriterion[];
  input: unknown;
  expectedOutput: unknown;
  expectedTools?: string[] | null;
  actualOutput: string;
  actualTools?: string[];
  latencyMs: number;
}): Promise<EvalScoreOutput> {
  const scores: Record<string, number> = {};
  const reasons: string[] = [];
  let allPassed = true;

  for (const ev of params.evaluators) {
    if (ev.type === "contains_keywords") {
      const kws = ev.keywords ?? [];
      const lower = params.actualOutput.toLowerCase();
      const matched = kws.filter((k) => lower.includes(k.toLowerCase()));
      const score = kws.length === 0 ? 1 : matched.length / kws.length;
      scores.contains_keywords = Number(score.toFixed(2));
      if (score < 1) {
        allPassed = false;
        reasons.push(`Missing keywords: ${kws.filter((k) => !lower.includes(k.toLowerCase())).join(", ")}`);
      } else {
        reasons.push("All required keywords present");
      }
    } else if (ev.type === "json_valid") {
      let valid = false;
      try {
        JSON.parse(params.actualOutput);
        valid = true;
      } catch {
        valid = false;
      }
      scores.json_valid = valid ? 1 : 0;
      if (!valid) {
        allPassed = false;
        reasons.push("Invalid JSON output");
      }
    } else if (ev.type === "latency_under_ms") {
      const maxMs = ev.maxMs ?? 2000;
      const ok = params.latencyMs <= maxMs;
      scores.latency_sla = ok ? 1 : 0;
      if (!ok) {
        allPassed = false;
        reasons.push(`Latency ${params.latencyMs}ms exceeded SLA ${maxMs}ms`);
      }
    } else if (ev.type === "tool_trajectory_match") {
      const expected = params.expectedTools ?? [];
      const actual = params.actualTools ?? [];
      const matched = expected.filter((t) => actual.includes(t));
      const score = expected.length === 0 ? 1 : matched.length / expected.length;
      scores.tool_trajectory = Number(score.toFixed(2));
      if (score < 1) {
        allPassed = false;
        reasons.push(`Tool trajectory mismatch (expected [${expected.join(",")}], got [${actual.join(",")}])`);
      }
    } else if (ev.type === "llm_judge") {
      const judgeRes = await runLlmJudge({
        input: params.input,
        expected: params.expectedOutput,
        actual: params.actualOutput,
        rubric: ev.rubric ?? "Accuracy, helpfulness, and policy adherence",
      });
      scores.llm_judge = judgeRes.score;
      reasons.push(judgeRes.reasoning);
      if (judgeRes.score < 0.7) {
        allPassed = false;
      }
    }
  }

  return {
    scores,
    passed: allPassed,
    reasoning: reasons.join(" | "),
  };
}
