"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scrubPii = scrubPii;
const PII_PATTERNS = [
    [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]"],
    [/\bsk-[A-Za-z0-9_-]{20,}\b/g, "[REDACTED_API_KEY]"],
    [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*\b/gi, "Bearer [REDACTED_TOKEN]"],
    [/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED_SSN]"],
    [/\b(?:\d[ -]*?){13,16}\b/g, "[REDACTED_CARD]"],
];
function scrubPii(payload) {
    const raw = typeof payload === "string" ? payload : JSON.stringify(payload ?? {});
    let output = raw;
    let redacted = false;
    for (const [pattern, replacement] of PII_PATTERNS) {
        const updated = output.replace(pattern, () => {
            redacted = true;
            return replacement;
        });
        output = updated;
    }
    return { json: output, redacted };
}
