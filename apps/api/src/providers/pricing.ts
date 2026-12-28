import type { Usage } from "../agent/types.js";

/** USD per million tokens. */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

// Claude prices from Anthropic's API docs (Oct 2026). Cache writes cost 1.25x input; the Haiku cache-read
// price assumes the usual 0.1x. OpenAI: check https://openai.com/api/pricing before trusting these numbers.
const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "gpt-5-mini": { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite: 0.25 },
};

export const hasPrice = (model: string) => model in PRICES;

export function costUsd(model: string, u: Omit<Usage, "costUsd">): number {
  const p = PRICES[model];
  if (!p) return 0;
  return (
    (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite) /
    1_000_000
  );
}
