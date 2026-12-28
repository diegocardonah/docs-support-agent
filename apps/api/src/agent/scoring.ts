export interface EvalItem {
  id: string;
  question: string;
  expect: "answer" | "unknown" | "handoff";
  sources: string[];
  mustInclude: string[];
  category: string;
}

export interface Observation {
  reply: string;
  sources: { id: string; verified: boolean }[];
  handoff: boolean;
}

export interface Score {
  pass: boolean;
  reason: string;
}

const NOT_KNOWN =
  /(don'?t|do not|doesn'?t|does not) (have|see|list|mention)|not (sure|able to find)|couldn'?t find|can'?t find|no information|isn'?t (covered|listed|mentioned)|not (covered|listed|mentioned)/i;

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

/** Transparent rules instead of an LLM judge, so anyone can check why an item passed or failed. */
export function scoreItem(item: EvalItem, obs: Observation): Score {
  if (item.expect === "handoff") {
    return obs.handoff ? { pass: true, reason: "handed off" } : { pass: false, reason: "did not hand off" };
  }
  if (item.expect === "unknown") {
    if (obs.handoff || NOT_KNOWN.test(obs.reply)) return { pass: true, reason: "said it doesn't know" };
    return { pass: false, reason: "answered a question the docs don't cover" };
  }
  if (obs.handoff) return { pass: false, reason: "handed off a question the docs answer" };
  const cited = obs.sources.filter((s) => s.verified).map((s) => s.id);
  if (!item.sources.some((s) => cited.includes(s))) {
    return { pass: false, reason: `no citation of ${item.sources.join(" or ")}` };
  }
  const reply = norm(obs.reply);
  const missing = item.mustInclude.filter((m) => !reply.includes(norm(m)));
  if (missing.length > 0) return { pass: false, reason: `missing ${missing.map((m) => `"${m}"`).join(", ")}` };
  return { pass: true, reason: "correct and cited" };
}
