export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export const emptyUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 });

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    costUsd: a.costUsd + b.costUsd,
  };
}

/** One logged step of a turn: a model call or a tool call. */
export interface Step {
  kind: "model" | "tool";
  name: string;
  input?: unknown;
  output?: unknown;
  usage?: Usage;
  latencyMs: number;
}

export interface ToolOutcome {
  /** What the model sees (JSON text). */
  content: string;
  isError?: boolean;
}

export interface TurnInput {
  /** Provider-native history from earlier turns. Each provider owns its own format. */
  history: unknown[];
  userMessage: string;
  exec(name: string, input: unknown): Promise<ToolOutcome>;
  onStep(step: Step): void;
  maxSteps: number;
  /** Stop calling the model once this turn has spent this much. */
  budgetLeftUsd: number;
}

export type StopReason = "done" | "cost_limit" | "max_steps" | "refusal" | "max_tokens" | "error";

export interface TurnResult {
  reply: string;
  /** History to store for the next turn. On an unfinished turn this is the history from before it. */
  history: unknown[];
  usage: Usage;
  stop: StopReason;
}

export type ProviderName = "anthropic" | "openai" | "mock";

export interface ChatProvider {
  readonly name: ProviderName;
  readonly model: string;
  runTurn(input: TurnInput): Promise<TurnResult>;
}

export const REPLIES = {
  costLimit: "I have to stop here: this demo conversation reached its spending limit. You can start a new one.",
  maxSteps: "I couldn't finish that one. Could you rephrase the question, or ask me to connect you with a person?",
  refusal: "I can't help with that here. If you need something from the shop, I can connect you with a person.",
  empty: "Sorry, I don't have an answer for that. Would you like me to connect you with a person?",
  error: "Something went wrong on our side. Please try again in a moment, or ask me to connect you with a person.",
};
