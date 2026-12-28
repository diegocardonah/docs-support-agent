import { REPLIES, emptyUsage, type ChatProvider, type TurnInput, type TurnResult } from "../agent/types.js";

const HANDOFF_RE =
  /\b(human|person|manager|supervisor|representative|someone real)\b|order\s*(number\s*)?#?\s*\d{3,}|#\d{4,}|charged (me )?twice|double[- ]charged|damaged|arrived broken|came broken/i;

const STOPWORDS = new Set(
  "a an the is are was were be do does did can could i you we my your our me to of in on for at by with and or it this that what how when where which who much many long any have has will would there their about from".split(" "),
);

const MIN_SIMILARITY = 0.45;

/**
 * No-LLM baseline: hands off on obvious keywords, otherwise returns the best-matching sentence
 * from the top passage. It runs the same tools and the same eval, at zero cost.
 */
export class MockProvider implements ChatProvider {
  readonly name = "mock" as const;
  readonly model = "mock-extractive";

  async runTurn(input: TurnInput): Promise<TurnResult> {
    const question = input.userMessage;
    const call = async (name: string, args: unknown) => {
      const t0 = Date.now();
      const outcome = await input.exec(name, args);
      input.onStep({ kind: "tool", name, input: args, output: outcome.content, latencyMs: Date.now() - t0 });
      return outcome;
    };

    let reply: string;
    if (HANDOFF_RE.test(question)) {
      await call("create_ticket", { summary: question.slice(0, 200), priority: "normal" });
      await call("handoff_to_human", { reason: "Needs a person (keyword match)" });
      reply = "I've passed this to our support team and opened a ticket. A person will follow up with you.";
    } else {
      const outcome = await call("search_docs", { query: question });
      const { passages } = JSON.parse(outcome.content) as { passages: { source: string; text: string; match: number | null }[] };
      const best = passages[0];
      if (!best || (best.match !== null && best.match < MIN_SIMILARITY)) {
        reply = REPLIES.empty;
      } else {
        reply = `${bestSentences(best.text, question)} [source: ${best.source}]`;
      }
    }
    const history = [...input.history, { role: "user", content: question }, { role: "assistant", content: reply }];
    return { reply, history, usage: emptyUsage(), stop: "done" };
  }
}

export function bestSentences(text: string, question: string): string {
  const terms = new Set(
    question
      .toLowerCase()
      .match(/[a-z0-9$]+/g)
      ?.filter((w) => w.length > 2 && !STOPWORDS.has(w)) ?? [],
  );
  const sentences = text
    .replace(/\n+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[-*]\s*/, "").trim())
    .filter(Boolean);
  if (sentences.length === 0) return text.slice(0, 300);
  const scoreOf = (s: string) => (s.toLowerCase().match(/[a-z0-9$]+/g) ?? []).filter((w) => terms.has(w) || terms.has(w.replace(/s$/, ""))).length;
  let best = 0;
  sentences.forEach((s, i) => {
    if (scoreOf(s) > scoreOf(sentences[best])) best = i;
  });
  const picked = [sentences[best]];
  if (sentences[best + 1] && picked[0].length < 120) picked.push(sentences[best + 1]);
  return picked.join(" ");
}
