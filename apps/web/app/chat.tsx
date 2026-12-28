"use client";

import { useEffect, useRef, useState } from "react";
import { api, type ChatResponse, type Health, type ProviderName, type StepRow } from "./api";

interface Message {
  role: "user" | "assistant";
  text: string;
  meta?: Pick<ChatResponse, "sources" | "handoff" | "ticketId" | "costUsd" | "stop">;
}

const SUGGESTIONS = [
  "How much is shipping for an e-bike?",
  "Can I return a jacket I bought on sale?",
  "Do you sell gift cards?",
  "My order #48213 never arrived",
];

const PROVIDER_LABEL: Record<ProviderName, string> = { anthropic: "Claude", openai: "OpenAI", mock: "No-LLM baseline" };

export function Chat() {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [provider, setProvider] = useState<ProviderName | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [steps, setSteps] = useState<StepRow[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const [waking, setWaking] = useState(false);

  // The free host puts the API to sleep when idle; the first request wakes it in about 30-60 seconds.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const deadline = Date.now() + 120_000;
      while (!cancelled) {
        try {
          const h = await api.health();
          if (cancelled) return;
          setHealth(h);
          setProvider(h.defaultProvider);
          setWaking(false);
          return;
        } catch {
          if (Date.now() > deadline) {
            setHealthError("The demo server isn't answering. Try again in a few minutes.");
            setWaking(false);
            return;
          }
          setWaking(true);
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  const totalCost = messages.reduce((sum, m) => sum + (m.meta?.costUsd ?? 0), 0);
  const model = health?.providers.find((p) => p.name === provider)?.model;

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setError(null);
    setMessages((m) => [...m, { role: "user", text: message }]);
    setBusy(true);
    try {
      const res = await api.chat({ conversationId: conversationId ?? undefined, message, provider: provider ?? undefined });
      setConversationId(res.conversationId);
      setMessages((m) => [
        ...m,
        { role: "assistant", text: res.reply, meta: { sources: res.sources, handoff: res.handoff, ticketId: res.ticketId, costUsd: res.costUsd, stop: res.stop } },
      ]);
      setSteps(await api.steps(res.conversationId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function reset(next?: ProviderName) {
    setConversationId(null);
    setMessages([]);
    setSteps([]);
    setError(null);
    if (next) setProvider(next);
  }

  return (
    <div className="shell">
      <header className="top">
        <div>
          <h1>Cumbre Cycles support</h1>
          <p className="muted">Answers from the shop&apos;s help documents, shows its sources and hands off to a person when it should.</p>
        </div>
        <div className="controls">
          {health && (
            <label>
              <span className="muted">Model</span>
              <select value={provider ?? ""} onChange={(e) => reset(e.target.value as ProviderName)} disabled={busy}>
                {health.providers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {PROVIDER_LABEL[p.name]} ({p.model})
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="ghost" onClick={() => reset()} disabled={busy || messages.length === 0}>
            New chat
          </button>
        </div>
      </header>

      <p className="notice">
        Demo with a made-up bike shop. Don&apos;t type personal information. Each chat has a small spending limit.
      </p>

      <main className="grid">
        <section className="chat" aria-label="Chat">
          <div className="messages" aria-live="polite">
            {healthError && <p className="error">{healthError}</p>}
            {waking && !healthError && (
              <p className="muted">Waking up the demo server. It sleeps when nobody is using it, so this takes about 30-60 seconds…</p>
            )}
            {messages.length === 0 && !healthError && (
              <div className="empty">
                <p>Ask about shipping, returns, repairs, rentals or store hours. Try one of these:</p>
                <div className="chips">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} className="chip" onClick={() => send(s)} disabled={busy || !health}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`bubble ${m.role}`}>
                <p>{m.text}</p>
                {m.meta && (
                  <div className="meta">
                    {m.meta.handoff && (
                      <span className="tag handoff">Passed to a person{m.meta.ticketId ? ` · ticket #${m.meta.ticketId}` : ""}</span>
                    )}
                    {m.meta.sources.map((s) => (
                      <span key={s.id} className={`tag ${s.verified ? "source" : "unverified"}`} title={s.verified ? "Retrieved in this turn" : "Cited but not retrieved"}>
                        {s.title}
                      </span>
                    ))}
                    {m.meta.stop !== "done" && <span className="tag warn">{m.meta.stop.replace("_", " ")}</span>}
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="bubble assistant typing">Looking it up…</div>}
            <div ref={endRef} />
          </div>
          {error && <p className="error">{error}</p>}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type a question…"
              maxLength={1000}
              disabled={busy || !health}
              aria-label="Your question"
            />
            <button type="submit" disabled={busy || !input.trim() || !health}>
              Send
            </button>
          </form>
        </section>

        <aside className="trace" aria-label="What the agent did">
          <h2>What the agent did</h2>
          <p className="muted small">
            {model ? `${PROVIDER_LABEL[provider!]} · ${model}` : "—"} · {health ? `${health.docs} docs, ${health.chunks} passages` : ""} · chat cost $
            {totalCost.toFixed(4)}
          </p>
          {steps.length === 0 ? (
            <p className="muted small">Each model call and tool call shows up here, with tokens, cost and time.</p>
          ) : (
            <ol className="steps">
              {steps.map((s) => (
                <li key={`${s.turn}-${s.step}`} className={s.kind}>
                  <div className="step-head">
                    <span className="step-name">
                      {s.turn}.{s.step} {s.kind === "tool" ? s.name : "model call"}
                    </span>
                    <span className="muted small">
                      {s.kind === "model" ? `${s.input_tokens}+${s.output_tokens} tok · $${s.cost_usd.toFixed(4)} · ` : ""}
                      {s.latency_ms} ms
                    </span>
                  </div>
                  {s.kind === "tool" && s.input != null && <code className="small">{JSON.stringify(s.input)}</code>}
                </li>
              ))}
            </ol>
          )}
        </aside>
      </main>
    </div>
  );
}
