export interface Embedder {
  readonly dims: number;
  embed(texts: string[]): Promise<number[][]>;
}

export const EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";

let shared: Promise<Embedder> | null = null;

/**
 * Runs on this machine: no API key, no per-query cost. The model (~23 MB) downloads on first use,
 * into MODEL_CACHE_DIR when set (the Docker image downloads it at build time). One instance per process.
 */
export function createLocalEmbedder(): Promise<Embedder> {
  shared ??= (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    if (process.env.MODEL_CACHE_DIR) env.cacheDir = process.env.MODEL_CACHE_DIR;
    const extractor = await pipeline("feature-extraction", EMBEDDING_MODEL);
    return {
      dims: 384,
      async embed(texts: string[]) {
        const output = await extractor(texts, { pooling: "mean", normalize: true });
        return output.tolist() as number[][];
      },
    };
  })();
  return shared;
}

export const toVectorLiteral = (v: number[]) => `[${v.join(",")}]`;
