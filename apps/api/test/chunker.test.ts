import { describe, expect, it } from "vitest";
import { chunkMarkdown } from "../src/retrieval/chunker.js";

describe("chunkMarkdown", () => {
  it("makes one chunk per section and keeps the doc title", () => {
    const md = "# Returns\n\nIntro line.\n\n## Window\nYou have 30 days.\n\n## Refunds\nRefunds take 5-7 business days.";
    const chunks = chunkMarkdown("returns", md);
    expect(chunks.map((c) => c.heading)).toEqual(["", "Window", "Refunds"]);
    expect(chunks.every((c) => c.docTitle === "Returns" && c.docId === "returns")).toBe(true);
    expect(chunks[1].content).toBe("You have 30 days.");
  });

  it("splits a long section by paragraph", () => {
    const para = "word ".repeat(150).trim();
    const md = `# T\n\n## Long\n${para}\n\n${para}\n\n${para}`;
    const chunks = chunkMarkdown("t", md);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.content.length <= 1200)).toBe(true);
  });
});
