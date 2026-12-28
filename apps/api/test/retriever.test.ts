import { describe, expect, it } from "vitest";
import { fuse } from "../src/retrieval/retriever.js";

const row = (id: number, doc: string, similarity?: number) => ({ id, doc_id: doc, doc_title: doc, heading: "", content: doc, similarity });

describe("fuse", () => {
  it("ranks a chunk found by both searches first", () => {
    const keyword = [row(1, "a"), row(2, "b")];
    const vector = [row(3, "c", 0.9), row(2, "b", 0.8)];
    const out = fuse(keyword, vector, 3);
    expect(out[0].source).toBe("b");
    expect(out[0].similarity).toBe(0.8);
    expect(out.find((p) => p.source === "a")?.similarity).toBeNull();
  });
});
