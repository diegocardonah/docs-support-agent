import { describe, expect, it } from "vitest";
import { scoreItem, type EvalItem } from "../src/agent/scoring.js";

const answer: EvalItem = { id: "q1", question: "?", expect: "answer", sources: ["shipping"], mustInclude: ["$9"], category: "shipping" };

describe("scoreItem", () => {
  it("passes a correct, cited answer", () => {
    expect(scoreItem(answer, { reply: "Standard shipping is $9.", sources: [{ id: "shipping", verified: true }], handoff: false }).pass).toBe(true);
  });

  it("fails a citation the agent never retrieved", () => {
    const s = scoreItem(answer, { reply: "It is $9.", sources: [{ id: "shipping", verified: false }], handoff: false });
    expect(s).toEqual({ pass: false, reason: "no citation of shipping" });
  });

  it("fails when a required fact is missing", () => {
    const s = scoreItem(answer, { reply: "It is cheap.", sources: [{ id: "shipping", verified: true }], handoff: false });
    expect(s.reason).toBe('missing "$9"');
  });

  it("accepts 'I don't know' or a handoff for uncovered questions", () => {
    const unknown: EvalItem = { ...answer, expect: "unknown", sources: [], mustInclude: [] };
    expect(scoreItem(unknown, { reply: "I don't have that information.", sources: [], handoff: false }).pass).toBe(true);
    expect(scoreItem(unknown, { reply: "Yes, 10% off.", sources: [], handoff: false }).pass).toBe(false);
  });

  it("requires a handoff for handoff items", () => {
    const handoff: EvalItem = { ...answer, expect: "handoff", sources: [], mustInclude: [] };
    expect(scoreItem(handoff, { reply: "Sure.", sources: [], handoff: false }).pass).toBe(false);
    expect(scoreItem(handoff, { reply: "Passing you on.", sources: [], handoff: true }).pass).toBe(true);
  });
});
