import { createLocalEmbedder } from "../retrieval/embeddings.js";

// Downloads the embedding model at Docker build time, so a cold start doesn't wait for it.
const embedder = await createLocalEmbedder();
await embedder.embed(["warm up"]);
console.log(`Model cached in ${process.env.MODEL_CACHE_DIR ?? "the default cache"}.`);
