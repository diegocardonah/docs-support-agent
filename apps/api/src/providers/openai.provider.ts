import OpenAI from "openai";
import { SYSTEM_PROMPT } from "../agent/prompt.js";
import { TOOLS } from "../agent/tools.js";
import { REPLIES, addUsage, emptyUsage, type ChatProvider, type TurnInput, type TurnResult, type Usage } from "../agent/types.js";
import { costUsd } from "./pricing.js";

type Message = OpenAI.Chat.ChatCompletionMessageParam;

/** Same agent, same tools and prompt, on the OpenAI Chat Completions API. */
export class OpenAIProvider implements ChatProvider {
  readonly name = "openai" as const;
  private readonly client: OpenAI;

  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new OpenAI({ apiKey });
  }

  async runTurn(input: TurnInput): Promise<TurnResult> {
    const before = input.history as Message[];
    const turn: Message[] = [...before, { role: "user", content: input.userMessage }];
    const tools: OpenAI.Chat.ChatCompletionTool[] = TOOLS.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.inputSchema, strict: true },
    }));
    let usage = emptyUsage();

    for (let step = 0; step < input.maxSteps; step++) {
      if (usage.costUsd >= input.budgetLeftUsd) return { reply: REPLIES.costLimit, history: before, usage, stop: "cost_limit" };
      const started = Date.now();
      const response = await this.client.chat.completions.create({
        model: this.model,
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...turn],
        tools,
        max_completion_tokens: 2048,
      });
      const choice = response.choices[0];
      const stepUsage = toUsage(this.model, response.usage);
      usage = addUsage(usage, stepUsage);
      input.onStep({
        kind: "model",
        name: response.model,
        output: { finish_reason: choice.finish_reason },
        usage: stepUsage,
        latencyMs: Date.now() - started,
      });

      if (choice.finish_reason === "content_filter") return { reply: REPLIES.refusal, history: before, usage, stop: "refusal" };

      const message = choice.message;
      const calls = (message.tool_calls ?? []).filter((c) => c.type === "function");
      turn.push({ role: "assistant", content: message.content, ...(calls.length ? { tool_calls: calls } : {}) });
      if (calls.length === 0) {
        return {
          reply: message.content?.trim() || REPLIES.empty,
          history: turn,
          usage,
          stop: choice.finish_reason === "length" ? "max_tokens" : "done",
        };
      }
      for (const call of calls) {
        const t0 = Date.now();
        let args: unknown = {};
        try {
          args = JSON.parse(call.function.arguments);
        } catch {
          args = {};
        }
        const outcome = await input.exec(call.function.name, args);
        input.onStep({ kind: "tool", name: call.function.name, input: args, output: outcome.content, latencyMs: Date.now() - t0 });
        turn.push({ role: "tool", tool_call_id: call.id, content: outcome.content });
      }
    }
    return { reply: REPLIES.maxSteps, history: before, usage, stop: "max_steps" };
  }
}

function toUsage(model: string, u: OpenAI.CompletionUsage | undefined): Usage {
  const cached = u?.prompt_tokens_details?.cached_tokens ?? 0;
  const counts = {
    inputTokens: (u?.prompt_tokens ?? 0) - cached,
    outputTokens: u?.completion_tokens ?? 0,
    cacheReadTokens: cached,
    cacheWriteTokens: 0,
  };
  return { ...counts, costUsd: costUsd(model, counts) };
}
