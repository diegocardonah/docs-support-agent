import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Pool } from "pg";
import { chunkMarkdown, type Chunk } from "../retrieval/chunker.js";
import { toVectorLiteral, type Embedder } from "../retrieval/embeddings.js";
import { SCHEMA_SQL } from "./schema.js";

export async function migrate(pool: Pool): Promise<void> {
  await pool.query(SCHEMA_SQL);
}

export interface IngestResult {
  docs: number;
  chunks: number;
  skipped: boolean;
}

/** Loads the Markdown docs into Postgres. With onlyIfChanged, it skips the work when the docs and settings haven't changed. */
export async function ingest(pool: Pool, docsDir: string, embedder: Embedder | null, onlyIfChanged = false): Promise<IngestResult> {
  const files = (await readdir(docsDir)).filter((f) => f.endsWith(".md")).sort();
  const contents = await Promise.all(files.map((f) => readFile(path.join(docsDir, f), "utf8")));
  const hash = createHash("sha256")
    .update(JSON.stringify({ files, contents, embeddings: embedder ? embedder.dims : 0 }))
    .digest("hex");

  if (onlyIfChanged) {
    const { rows } = await pool.query<{ value: string }>("select value from meta where key = 'docs_hash'");
    if (rows[0]?.value === hash) return { docs: files.length, chunks: 0, skipped: true };
  }

  const chunks: Chunk[] = files.flatMap((f, i) => chunkMarkdown(path.basename(f, ".md"), contents[i]));
  const vectors: (number[] | null)[] = [];
  for (let i = 0; i < chunks.length; i += 16) {
    const batch = chunks.slice(i, i + 16);
    if (embedder) vectors.push(...(await embedder.embed(batch.map((c) => `${c.docTitle}. ${c.heading}. ${c.content}`))));
    else vectors.push(...batch.map(() => null));
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("truncate chunks");
    for (const [i, c] of chunks.entries()) {
      const v = vectors[i];
      await client.query("insert into chunks (doc_id, doc_title, heading, content, embedding) values ($1, $2, $3, $4, $5::vector)", [
        c.docId,
        c.docTitle,
        c.heading,
        c.content,
        v ? toVectorLiteral(v) : null,
      ]);
    }
    await client.query(
      "insert into meta (key, value) values ('docs_hash', $1) on conflict (key) do update set value = excluded.value",
      [hash],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
  return { docs: files.length, chunks: chunks.length, skipped: false };
}
