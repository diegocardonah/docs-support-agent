import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { ingest, migrate } from "./db/setup.js";
import { createLocalEmbedder } from "./retrieval/embeddings.js";
import { DOCS_DIR } from "./scripts/paths.js";

async function bootstrap() {
  const config = loadConfig();
  if (config.AUTO_SETUP) {
    const pool = createPool(config.DATABASE_URL);
    await migrate(pool);
    const result = await ingest(pool, DOCS_DIR, config.EMBEDDINGS === "local" ? await createLocalEmbedder() : null, true);
    console.log(result.skipped ? "Docs unchanged, skipping ingest." : `Ingested ${result.docs} docs as ${result.chunks} chunks.`);
    await pool.end();
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set("trust proxy", config.TRUST_PROXY); // visitor IP for rate limiting; see TRUST_PROXY in .env.example
  app.disable("x-powered-by");
  app.enableCors({ origin: config.WEB_ORIGIN.split(",").map((o) => o.trim()) });
  await app.listen(config.PORT);
  console.log(`API on http://localhost:${config.PORT}`);
}

void bootstrap();
