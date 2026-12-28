import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().default("postgres://agent:agent@localhost:5544/support_agent"),
  PORT: z.coerce.number().default(3001),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  /** Proxy hops in front of the API (1 on most hosts). 0 = use the socket IP, so X-Forwarded-For can't be faked. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  PROVIDER: z.enum(["auto", "anthropic", "openai", "mock"]).default("auto"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
  ANTHROPIC_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-5-mini"),
  EMBEDDINGS: z.enum(["local", "none"]).default("local"),
  /** On boot, create the tables and load the docs if they changed. For hosts where you can't run commands. */
  AUTO_SETUP: z.stringbool().default(false),
  MAX_COST_PER_CONVERSATION_USD: z.coerce.number().positive().default(0.1),
  DAILY_BUDGET_USD: z.coerce.number().positive().default(2),
  MAX_STEPS_PER_TURN: z.coerce.number().int().positive().default(6),
  MAX_TURNS_PER_CONVERSATION: z.coerce.number().int().positive().default(20),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Empty values in .env count as unset.
  const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ""));
  return schema.parse(clean);
}
