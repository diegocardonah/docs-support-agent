export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export type ProviderName = "anthropic" | "openai" | "mock";

export interface Health {
  defaultProvider: ProviderName;
  providers: { name: ProviderName; model: string }[];
  docs: number;
  chunks: number;
}

export interface ChatResponse {
  conversationId: string;
  provider: ProviderName;
  model: string;
  reply: string;
  sources: { id: string; title: string; verified: boolean }[];
  handoff: boolean;
  ticketId: number | null;
  costUsd: number;
  stop: string;
}

export interface StepRow {
  turn: number;
  step: number;
  kind: "model" | "tool";
  name: string;
  input: unknown;
  output: unknown;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  latency_ms: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const message = Array.isArray(body?.message) ? body.message.join("; ") : body?.message;
    throw new Error(res.status === 429 ? "Too many messages. Wait a few minutes and try again." : (message ?? `Request failed (${res.status})`));
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => request<Health>("/health"),
  chat: (body: { conversationId?: string; message: string; provider?: ProviderName }) =>
    request<ChatResponse>("/chat", { method: "POST", body: JSON.stringify(body) }),
  steps: (conversationId: string) => request<StepRow[]>(`/conversations/${conversationId}/steps`),
};
