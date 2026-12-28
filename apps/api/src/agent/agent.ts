import type { Retriever } from "../retrieval/retriever.js";
import { extractCitations, stripCitations } from "./citations.js";
import { REPLIES, addUsage, emptyUsage, type ChatProvider, type Step, type StopReason, type ToolOutcome, type TurnResult, type Usage } from "./types.js";

export interface TicketSink {
  create(summary: string, priority: string): Promise<number>;
}

export interface TurnOutcome {
  reply: string;
  replyRaw: string;
  /** verified = the agent actually retrieved that document in this turn (catches made-up citations). */
  sources: { id: string; title: string; verified: boolean }[];
  handoff: boolean;
  ticketId: number | null;
  usage: Usage;
  stop: StopReason;
  steps: Step[];
  history: unknown[];
}

const PRIORITIES = new Set(["low", "normal", "high"]);

/** Runs one customer turn on any provider and executes the three tools. Shared by the API and the eval. */
export class SupportAgent {
  constructor(
    private readonly provider: ChatProvider,
    private readonly retriever: Retriever,
    private readonly tickets: TicketSink,
    private readonly maxSteps: number,
  ) {}

  async turn(history: unknown[], message: string, budgetLeftUsd: number): Promise<TurnOutcome> {
    const steps: Step[] = [];
    const retrieved = new Map<string, string>();
    let handoff = false;
    let ticketId: number | null = null;

    const exec = async (name: string, rawInput: unknown): Promise<ToolOutcome> => {
      const input = (rawInput ?? {}) as Record<string, unknown>;
      switch (name) {
        case "search_docs": {
          const query = String(input.query ?? "").slice(0, 300);
          const passages = await this.retriever.search(query, 4);
          for (const p of passages) retrieved.set(p.source, p.title);
          return {
            content: JSON.stringify({
              passages: passages.map((p) => ({
                source: p.source,
                title: p.title,
                heading: p.heading,
                text: p.text,
                match: p.similarity === null ? null : Math.round(p.similarity * 100) / 100,
              })),
            }),
          };
        }
        case "create_ticket": {
          const priority = PRIORITIES.has(String(input.priority)) ? String(input.priority) : "normal";
          ticketId = await this.tickets.create(String(input.summary ?? "").slice(0, 500), priority);
          return { content: JSON.stringify({ ticket_id: ticketId, status: "created" }) };
        }
        case "handoff_to_human":
          handoff = true;
          return {
            content: JSON.stringify({
              status: "queued",
              note: "Tell the customer a person from the team will follow up. Only give a reply time if the documents state one.",
            }),
          };
        default:
          return { content: `Unknown tool: ${name}`, isError: true };
      }
    };

    let result: TurnResult;
    try {
      result = await this.provider.runTurn({
        history,
        userMessage: message,
        exec,
        onStep: (s) => steps.push(s),
        maxSteps: this.maxSteps,
        budgetLeftUsd,
      });
    } catch (error) {
      // Keep the steps that already ran (and cost money) so they are logged and count toward the budgets.
      console.error(`[agent] ${this.provider.name} failed:`, error instanceof Error ? error.message : error);
      result = { reply: REPLIES.error, history, usage: emptyUsage(), stop: "error" };
    }
    // Cost comes from the logged steps, so a failed turn is still counted.
    const usage = steps.reduce((sum, s) => (s.usage ? addUsage(sum, s.usage) : sum), emptyUsage());

    const sources = extractCitations(result.reply).map((id) => ({
      id,
      title: retrieved.get(id) ?? id,
      verified: retrieved.has(id),
    }));
    return {
      reply: stripCitations(result.reply),
      replyRaw: result.reply,
      sources,
      handoff,
      ticketId,
      usage,
      stop: result.stop,
      steps,
      history: result.history,
    };
  }
}
