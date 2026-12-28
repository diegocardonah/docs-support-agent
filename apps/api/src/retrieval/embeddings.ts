export interface Embedder {
  readonly dims: number;
  embed(texts: string[]): Promise<number[][]>;
}

export const EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";

/** Runs on this machine: no API key, no per-query cost. The model (~23 MB) downloads on first use. */
export async function createLocalEmbedder(): Promise<Embedder> {
  const { pipeline } = await import("@huggingface/transformers");
  const extractor = await pipeline("feature-extraction", EMBEDDING_MODEL);
  return {
    dims: 384,
    async embed(texts: string[]) {
      const output = await extractor(texts, { pooling: "mean", normalize: true });
      return output.tolist() as number[][];
    },
  };
}

export const toVectorLiteral = (v: number[]) => `[${v.join(",")}]`;
