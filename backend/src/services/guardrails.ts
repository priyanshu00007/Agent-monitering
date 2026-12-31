const INJECTION_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  {
    name: "ignore_instructions",
    regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  },
  {
    name: "system_prompt_exfiltration",
    regex: /(reveal|print|show|output)\s+(your|the)\s+(system\s+prompt|hidden\s+instructions)/i,
  },
  {
    name: "developer_mode_jailbreak",
    regex: /(enter\s+developer\s+mode|DAN\s+mode|bypass\s+safety)/i,
  },
];

export function detectPromptInjection(payload: unknown): string | null {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload ?? "");
  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(text)) {
      return p.name;
    }
  }
  return null;
}
