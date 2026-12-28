import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT } from "../agent/prompt.js";
import { TOOLS } from "../agent/tools.js";
import { REPLIES, addUsage, emptyUsage, type ChatProvider, type TurnInput, type TurnResult, type Usage } from "../agent/types.js";
import { costUsd } from "./pricing.js";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

// Server-side refusal fallback ("default" picks the fallback model by refusal category).
// Opus 5.5 and Sonnet 5.5 accept it on the Claude API; Haiku 5.5 has no server-side fallback.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

export class AnthropicProvider implements ChatProvider {
  readonly name = "anthropic" as const;
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    private readonly effort: Effort,
  ) {
    this.client = new Anthropic({ apiKey });
  }

  async runTurn(input: TurnInput): Promise<TurnResult> {
    const before = input.history as Anthropic.Beta.BetaMessageParam[];
    const messages: Anthropic.Beta.BetaMessageParam[] = [...before, { role: "user", content: input.userMessage }];
    const tools: Anthropic.Beta.BetaTool[] = TOOLS.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
      strict: true,
    }));
    let usage = emptyUsage();

    for (let step = 0; step < input.maxSteps; step++) {
      if (usage.costUsd >= input.budgetLeftUsd) return { reply: REPLIES.costLimit, history: before, usage, stop: "cost_limit" };
      const started = Date.now();
      const response = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: 2048, // includes thinking; also bounds how far one call can overshoot the spend cap
        system: SYSTEM_PROMPT,
        tools,
        messages,
        output_config: { effort: this.effort },
        cache_control: { type: "ephemeral" }, // caches the stable prefix (tools + system + earlier turns)
        ...(FALLBACK_MODELS.has(this.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });

      const stepUsage = toUsage(response.model, response.usage);
      usage = addUsage(usage, stepUsage);
      input.onStep({
        kind: "model",
        name: response.model,
        output: { stop_reason: response.stop_reason },
        usage: stepUsage,
        latencyMs: Date.now() - started,
      });

      // A declined turn is not added to the history, so the next turn starts from a clean prefix.
      if (response.stop_reason === "refusal") return { reply: REPLIES.refusal, history: before, usage, stop: "refusal" };

      // Keep every block unchanged (thinking blocks included): the API needs them back as they came.
      messages.push({ role: "assistant", content: response.content });
      if (response.stop_reason === "pause_turn") continue;

      const toolUses = response.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
        const text = response.content
          .map((b) => (b.type === "text" ? b.text : ""))
          .join("\n")
          .trim();
        return {
          reply: text || REPLIES.empty,
          history: messages,
          usage,
          stop: response.stop_reason === "max_tokens" ? "max_tokens" : "done",
        };
      }

      // All results of one assistant turn go back in a single user message.
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const call of toolUses) {
        const t0 = Date.now();
        const outcome = await input.exec(call.name, call.input);
        input.onStep({ kind: "tool", name: call.name, input: call.input, output: outcome.content, latencyMs: Date.now() - t0 });
        results.push({ type: "tool_result", tool_use_id: call.id, content: outcome.content, is_error: outcome.isError ?? false });
      }
      messages.push({ role: "user", content: results });
    }
    return { reply: REPLIES.maxSteps, history: before, usage, stop: "max_steps" };
  }
}

function toUsage(model: string, u: Anthropic.Beta.BetaUsage): Usage {
  const counts = {
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
  return { ...counts, costUsd: costUsd(model, counts) };
}
