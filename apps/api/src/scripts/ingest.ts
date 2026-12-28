import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { ingest, migrate } from "../db/setup.js";
import { createLocalEmbedder } from "../retrieval/embeddings.js";
import { DOCS_DIR } from "./paths.js";

async function main() {
  const config = loadConfig();
  const pool = createPool(config.DATABASE_URL);
  await migrate(pool);
  if (config.EMBEDDINGS === "local") console.log("Embedding chunks locally (first run downloads the model)...");
  const result = await ingest(pool, DOCS_DIR, config.EMBEDDINGS === "local" ? await createLocalEmbedder() : null);
  await pool.end();
  console.log(`Ingested ${result.docs} documents as ${result.chunks} chunks (embeddings: ${config.EMBEDDINGS}).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
