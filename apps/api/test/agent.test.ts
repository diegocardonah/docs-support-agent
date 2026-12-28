import { describe, expect, it } from "vitest";
import { SupportAgent } from "../src/agent/agent.js";
import type { ChatProvider, TurnInput, TurnResult } from "../src/agent/types.js";
import { emptyUsage } from "../src/agent/types.js";
import { MockProvider } from "../src/providers/mock.provider.js";
import type { Retriever } from "../src/retrieval/retriever.js";

const retriever: Retriever = {
  async search() {
    return [{ source: "shipping", title: "Shipping", heading: "Rates", text: "Standard shipping costs $9 and takes 5-7 business days. Express costs $24.", score: 1, similarity: 0.7 }];
  },
};
const tickets = { create: async () => 42 };

/** Scripted provider: calls the tools it is given, then replies with fixed text. */
class Scripted implements ChatProvider {
  readonly name = "mock" as const;
  readonly model = "scripted";
  constructor(private readonly calls: [string, unknown][], private readonly reply: string) {}
  async runTurn(input: TurnInput): Promise<TurnResult> {
    for (const [name, args] of this.calls) await input.exec(name, args);
    return { reply: this.reply, history: [], usage: emptyUsage(), stop: "done" };
  }
}

describe("SupportAgent", () => {
  it("marks citations as verified only when the document was retrieved", async () => {
    const agent = new SupportAgent(new Scripted([["search_docs", { query: "shipping" }]], "It's $9 [source: shipping] [source: returns]."), retriever, tickets, 6);
    const out = await agent.turn([], "how much is shipping", 1);
    expect(out.sources).toEqual([
      { id: "shipping", title: "Shipping", verified: true },
      { id: "returns", title: "returns", verified: false },
    ]);
    expect(out.reply).toBe("It's $9.");
  });

  it("records a handoff and the ticket id", async () => {
    const agent = new SupportAgent(
      new Scripted([["create_ticket", { summary: "Order #48213", priority: "high" }], ["handoff_to_human", { reason: "order status" }]], "A person will follow up."),
      retriever,
      tickets,
      6,
    );
    const out = await agent.turn([], "where is order #48213", 1);
    expect(out.handoff).toBe(true);
    expect(out.ticketId).toBe(42);
  });

  it("returns an error result for an unknown tool", async () => {
    let seen = "";
    const provider: ChatProvider = {
      name: "mock",
      model: "x",
      async runTurn(input) {
        const r = await input.exec("delete_everything", {});
        seen = r.content;
        return { reply: "ok", history: [], usage: emptyUsage(), stop: "done" };
      },
    };
    await new SupportAgent(provider, retriever, tickets, 6).turn([], "hi", 1);
    expect(seen).toContain("Unknown tool");
  });

  it("mock provider answers from the top passage with a citation", async () => {
    const out = await new SupportAgent(new MockProvider(), retriever, tickets, 6).turn([], "How much does express shipping cost?", 1);
    expect(out.reply).toContain("$24");
    expect(out.sources[0]).toMatchObject({ id: "shipping", verified: true });
  });

  it("mock provider hands off when the customer mentions an order number", async () => {
    const out = await new SupportAgent(new MockProvider(), retriever, tickets, 6).turn([], "Where is my order #48213??", 1);
    expect(out.handoff).toBe(true);
  });
});

describe("SupportAgent when the provider fails", () => {
  it("returns a friendly reply and keeps the cost of steps that already ran", async () => {
    const provider: ChatProvider = {
      name: "anthropic",
      model: "claude-opus-5-5",
      async runTurn(input) {
        input.onStep({ kind: "model", name: "claude-opus-5-5", usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.006 }, latencyMs: 900 });
        throw new Error("529 overloaded");
      },
    };
    const out = await new SupportAgent(provider, retriever, tickets, 6).turn([{ role: "user", content: "earlier" }], "hi", 1);
    expect(out.stop).toBe("error");
    expect(out.reply).toMatch(/went wrong/);
    expect(out.usage.costUsd).toBeCloseTo(0.006);
    expect(out.steps).toHaveLength(1);
    expect(out.history).toEqual([{ role: "user", content: "earlier" }]);
  });
});
