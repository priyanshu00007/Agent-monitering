"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculateCostUsd = calculateCostUsd;
// Prices in USD per 1M tokens: [input, cachedInput, output]
const MODEL_PRICING_PER_1M = {
    "gpt-4o": [2.5, 1.25, 10.0],
    "gpt-4o-mini": [0.15, 0.075, 0.6],
    "o3-mini": [1.1, 0.55, 4.4],
    "claude-3-5-sonnet": [3.0, 0.3, 15.0],
    "claude-3-7-sonnet": [3.0, 0.3, 15.0],
    "claude-sonnet-4": [3.0, 0.3, 15.0],
    "claude-3-5-haiku": [0.8, 0.08, 4.0],
    "gemini-2.0-flash": [0.1, 0.025, 0.4],
    "gemini-2.5-pro": [1.25, 0.31, 10.0],
};
function calculateCostUsd(model, promptTokens, completionTokens, cachedTokens = 0) {
    if (!model)
        return 0;
    const normalized = model.toLowerCase();
    let matched;
    for (const [key, prices] of Object.entries(MODEL_PRICING_PER_1M)) {
        if (normalized.includes(key)) {
            matched = prices;
            break;
        }
    }
    if (!matched)
        return 0;
    const [inputPrice, cachedPrice, outputPrice] = matched;
    const uncachedPrompt = Math.max(0, promptTokens - cachedTokens);
    const cost = (uncachedPrompt / 1_000_000) * inputPrice +
        (cachedTokens / 1_000_000) * cachedPrice +
        (completionTokens / 1_000_000) * outputPrice;
    return Number(cost.toFixed(8));
}
