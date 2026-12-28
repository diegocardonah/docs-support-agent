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

const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12",
};

/**
 * Lowercases and evens out ways of writing the same fact, so "a 5-year warranty", "five years" and
 * "5 years" all match. The first eval run failed a correct answer ("5-year") on exact text alone.
 */
export function norm(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve)\b/g, (w) => NUMBER_WORDS[w])
    .replace(/\b(\d+)[\s-](year|month|week|day|hour|minute|mile)s?\b/g, "$1 $2s")
    .replace(/\s+/g, " ");
}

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
  const missing = item.mustInclude.filter((m) => !containsTerm(reply, norm(m)));
  if (missing.length > 0) return { pass: false, reason: `missing ${missing.map((m) => `"${m}"`).join(", ")}` };
  return { pass: true, reason: "correct and cited" };
}

/** Whole-term match, so "5 days" doesn't count inside "15 days" and "$9" doesn't count inside "$99". */
function containsTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^0-9a-z])${escaped}($|[^0-9a-z])`).test(text);
}
