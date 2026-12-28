import { BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { Pool } from "pg";
import { SupportAgent } from "../agent/agent.js";
import { REPLIES, type ProviderName } from "../agent/types.js";
import type { Config } from "../config.js";
import type { ProviderRegistry } from "../providers/registry.js";
import type { Retriever } from "../retrieval/retriever.js";
import { CONFIG, POOL, PROVIDERS, RETRIEVER } from "../tokens.js";

export interface ChatRequest {
  conversationId?: string;
  message: string;
  provider?: ProviderName;
}

interface ConversationRow {
  id: string;
  provider: ProviderName;
  model: string;
  history: unknown[];
  turns: number;
  cost_usd: string;
}

const MAX_STORED_OUTPUT = 4000;

@Injectable()
export class ChatService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(POOL) private readonly pool: Pool,
    @Inject(PROVIDERS) private readonly providers: ProviderRegistry,
    @Inject(RETRIEVER) private readonly retriever: Retriever,
  ) {}

  async chat(req: ChatRequest) {
    const spentToday = await this.spentToday();
    if (spentToday >= this.config.DAILY_BUDGET_USD) {
      throw new ServiceUnavailableException("The demo reached today's budget. Please try again tomorrow.");
    }

    const conversation = req.conversationId ? await this.load(req.conversationId) : await this.create(req.provider);
    if (conversation.turns >= this.config.MAX_TURNS_PER_CONVERSATION) {
      throw new BadRequestException("This conversation is long enough for a demo. Start a new one.");
    }
    // A conversation stays on the provider it started with: each provider stores history in its own format.
    const provider = this.providers.get(conversation.provider);
    const budgetLeft = Math.min(
      this.config.MAX_COST_PER_CONVERSATION_USD - Number(conversation.cost_usd),
      this.config.DAILY_BUDGET_USD - spentToday,
    );
    if (budgetLeft <= 0) {
      return this.response(conversation.id, provider.name, provider.model, { reply: REPLIES.costLimit, sources: [], handoff: false, ticketId: null, costUsd: 0, stop: "cost_limit" });
    }

    const agent = new SupportAgent(
      provider,
      this.retriever,
      {
        create: async (summary, priority) => {
          const { rows } = await this.pool.query<{ id: string }>(
            "insert into tickets (conversation_id, summary, priority) values ($1, $2, $3) returning id",
            [conversation.id, summary, priority],
          );
          return Number(rows[0].id);
        },
      },
      this.config.MAX_STEPS_PER_TURN,
    );
    const turn = conversation.turns + 1;
    const out = await agent.turn(conversation.history, req.message, budgetLeft);

    const client = await this.pool.connect();
    try {
      await client.query("begin");
      for (const [i, s] of out.steps.entries()) {
        await client.query(
          `insert into agent_steps (conversation_id, turn, step, kind, name, input, output, input_tokens, output_tokens, cost_usd, latency_ms)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            conversation.id,
            turn,
            i + 1,
            s.kind,
            s.name,
            JSON.stringify(s.input ?? null),
            JSON.stringify(truncate(s.output)),
            s.usage ? s.usage.inputTokens + s.usage.cacheReadTokens + s.usage.cacheWriteTokens : 0,
            s.usage?.outputTokens ?? 0,
            s.usage?.costUsd ?? 0,
            s.latencyMs,
          ],
        );
      }
      await client.query(
        `update conversations set history = $2, turns = turns + 1, cost_usd = cost_usd + $3,
                handoff = handoff or $4, updated_at = now() where id = $1`,
        [conversation.id, JSON.stringify(out.history), out.usage.costUsd, out.handoff],
      );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }

    return this.response(conversation.id, provider.name, provider.model, {
      reply: out.reply,
      sources: out.sources,
      handoff: out.handoff,
      ticketId: out.ticketId,
      costUsd: out.usage.costUsd,
      stop: out.stop,
    });
  }

  async steps(conversationId: string) {
    const { rows } = await this.pool.query(
      `select turn, step, kind, name, input, output, input_tokens, output_tokens, cost_usd::float as cost_usd, latency_ms
         from agent_steps where conversation_id = $1 order by turn, step`,
      [conversationId],
    );
    return rows;
  }

  private counts: { docs: number; chunks: number; at: number } | null = null;

  async health() {
    // Cached for a minute: the endpoint has no rate limit, so repeated calls shouldn't each hit the database.
    if (!this.counts || Date.now() - this.counts.at > 60_000) {
      const { rows } = await this.pool.query<{ chunks: string; docs: string }>(
        "select count(*) as chunks, count(distinct doc_id) as docs from chunks",
      );
      this.counts = { docs: Number(rows[0].docs), chunks: Number(rows[0].chunks), at: Date.now() };
    }
    return {
      ok: true,
      defaultProvider: this.providers.defaultName,
      providers: this.providers.available(),
      docs: this.counts.docs,
      chunks: this.counts.chunks,
      embeddings: this.config.EMBEDDINGS,
    };
  }

  private response(conversationId: string, provider: ProviderName, model: string, body: Record<string, unknown>) {
    return { conversationId, provider, model, ...body };
  }

  private async spentToday(): Promise<number> {
    const { rows } = await this.pool.query<{ spent: string | null }>(
      "select coalesce(sum(cost_usd), 0) as spent from agent_steps where created_at >= date_trunc('day', now())",
    );
    return Number(rows[0].spent ?? 0);
  }

  private async load(id: string): Promise<ConversationRow> {
    const { rows } = await this.pool.query<ConversationRow>("select * from conversations where id = $1", [id]);
    if (!rows[0]) throw new NotFoundException("Conversation not found");
    return rows[0];
  }

  private async create(name?: ProviderName): Promise<ConversationRow> {
    const provider = this.providers.get(name);
    const { rows } = await this.pool.query<ConversationRow>(
      "insert into conversations (provider, model) values ($1, $2) returning *",
      [provider.name, provider.model],
    );
    return rows[0];
  }
}

function truncate(value: unknown): unknown {
  if (typeof value === "string" && value.length > MAX_STORED_OUTPUT) return `${value.slice(0, MAX_STORED_OUTPUT)}...`;
  return value ?? null;
}
