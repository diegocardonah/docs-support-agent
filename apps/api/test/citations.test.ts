import { describe, expect, it } from "vitest";
import { extractCitations, stripCitations } from "../src/agent/citations.js";

describe("citations", () => {
  it("reads single and grouped citations", () => {
    const text = "Shipping is $9 [source: shipping]. Returns take 30 days [sources: returns, warranty].";
    expect(extractCitations(text)).toEqual(["shipping", "returns", "warranty"]);
  });

  it("removes citations and tidies the spacing", () => {
    expect(stripCitations("Shipping is $9 [source: shipping]. Done.")).toBe("Shipping is $9. Done.");
  });
});
