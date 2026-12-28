import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { loadConfig } from "./config.js";

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set("trust proxy", config.TRUST_PROXY); // visitor IP for rate limiting; see TRUST_PROXY in .env.example
  app.disable("x-powered-by");
  app.enableCors({ origin: config.WEB_ORIGIN.split(",").map((o) => o.trim()) });
  await app.listen(config.PORT);
  console.log(`API on http://localhost:${config.PORT}`);
}

void bootstrap();
