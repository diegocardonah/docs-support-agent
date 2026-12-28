import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { chunkMarkdown, type Chunk } from "../retrieval/chunker.js";
import { createLocalEmbedder, toVectorLiteral } from "../retrieval/embeddings.js";
import { DOCS_DIR } from "./paths.js";

async function main() {
  const config = loadConfig();
  const files = (await readdir(DOCS_DIR)).filter((f) => f.endsWith(".md")).sort();
  const chunks: Chunk[] = [];
  for (const file of files) {
    chunks.push(...chunkMarkdown(path.basename(file, ".md"), await readFile(path.join(DOCS_DIR, file), "utf8")));
  }

  let vectors: (number[] | null)[] = chunks.map(() => null);
  if (config.EMBEDDINGS === "local") {
    console.log("Embedding chunks locally (first run downloads the model)...");
    const embedder = await createLocalEmbedder();
    vectors = [];
    for (let i = 0; i < chunks.length; i += 16) {
      const batch = chunks.slice(i, i + 16).map((c) => `${c.docTitle}. ${c.heading}. ${c.content}`);
      vectors.push(...(await embedder.embed(batch)));
    }
  }

  const pool = createPool(config.DATABASE_URL);
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("truncate chunks");
    for (const [i, c] of chunks.entries()) {
      const v = vectors[i];
      await client.query(
        "insert into chunks (doc_id, doc_title, heading, content, embedding) values ($1, $2, $3, $4, $5::vector)",
        [c.docId, c.docTitle, c.heading, c.content, v ? toVectorLiteral(v) : null],
      );
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
  console.log(`Ingested ${files.length} documents as ${chunks.length} chunks (embeddings: ${config.EMBEDDINGS}).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
