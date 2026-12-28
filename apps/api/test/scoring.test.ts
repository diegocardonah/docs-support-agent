import { describe, expect, it } from "vitest";
import { norm, scoreItem, type EvalItem } from "../src/agent/scoring.js";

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

describe("norm", () => {
  it("matches the same fact written different ways", () => {
    const item: EvalItem = { id: "q", question: "?", expect: "answer", sources: ["warranty"], mustInclude: ["5 years"], category: "warranty" };
    for (const reply of ["Frames have a 5-year warranty.", "Frames are covered for five years.", "It is 5 years."]) {
      expect(scoreItem(item, { reply, sources: [{ id: "warranty", verified: true }], handoff: false }).pass).toBe(true);
    }
  });

  it("does not count a number inside a bigger one", () => {
    const item: EvalItem = { id: "q", question: "?", expect: "answer", sources: ["returns"], mustInclude: ["5 days", "$9"], category: "returns" };
    const s = scoreItem(item, { reply: "You have a 15-day window and it costs $99.", sources: [{ id: "returns", verified: true }], handoff: false });
    expect(s).toEqual({ pass: false, reason: 'missing "5 days", "$9"' });
    expect(norm("15-day window")).toBe("15 days window");
  });
});
