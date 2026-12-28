import { readFile } from "node:fs/promises";
import path from "node:path";
import type { EvalItem } from "../agent/scoring.js";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { createLocalEmbedder } from "../retrieval/embeddings.js";
import { PgRetriever } from "../retrieval/retriever.js";
import { EVALS_DIR } from "./paths.js";

/** Free check of the search step alone: is the right document in the top 4 for each answerable question? */
async function main() {
  const config = loadConfig();
  const items = (JSON.parse(await readFile(path.join(EVALS_DIR, "questions.json"), "utf8")) as EvalItem[]).filter((q) => q.expect === "answer");
  const pool = createPool(config.DATABASE_URL);
  const modes = [
    { name: "keyword only", retriever: new PgRetriever(pool, null) },
    ...(config.EMBEDDINGS === "local" ? [{ name: "hybrid (keyword + vector)", retriever: new PgRetriever(pool, await createLocalEmbedder()) }] : []),
  ];
  for (const mode of modes) {
    let hit1 = 0;
    let hit4 = 0;
    const misses: string[] = [];
    for (const item of items) {
      const found = (await mode.retriever.search(item.question, 4)).map((p) => p.source);
      if (item.sources.includes(found[0])) hit1++;
      if (item.sources.every((s) => found.includes(s))) hit4++;
      else misses.push(`  ${item.id} wants ${item.sources.join("+")}, got ${found.join(", ")}`);
    }
    console.log(`${mode.name}: top-1 ${hit1}/${items.length}, all sources in top-4 ${hit4}/${items.length}`);
    if (misses.length) console.log(misses.join("\n"));
  }
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
