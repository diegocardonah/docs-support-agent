import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import type { Pool } from "pg";
import { ChatController } from "./chat/chat.controller.js";
import { ChatService } from "./chat/chat.service.js";
import { loadConfig, type Config } from "./config.js";
import { createPool } from "./db/pool.js";
import { ProviderRegistry } from "./providers/registry.js";
import { createLocalEmbedder } from "./retrieval/embeddings.js";
import { PgRetriever } from "./retrieval/retriever.js";
import { CONFIG, POOL, PROVIDERS, RETRIEVER } from "./tokens.js";

@Module({
  // 30 requests per visitor every 10 minutes keeps a public demo cheap.
  imports: [ThrottlerModule.forRoot([{ ttl: 600_000, limit: 30 }])],
  controllers: [ChatController],
  providers: [
    ChatService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: POOL, inject: [CONFIG], useFactory: (c: Config) => createPool(c.DATABASE_URL) },
    { provide: PROVIDERS, inject: [CONFIG], useFactory: (c: Config) => new ProviderRegistry(c) },
    {
      provide: RETRIEVER,
      inject: [CONFIG, POOL],
      useFactory: async (c: Config, pool: Pool) => new PgRetriever(pool, c.EMBEDDINGS === "local" ? await createLocalEmbedder() : null),
    },
  ],
})
export class AppModule {}
