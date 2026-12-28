import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { SupportAgent } from "../agent/agent.js";
import { scoreItem, type EvalItem } from "../agent/scoring.js";
import type { ProviderName } from "../agent/types.js";
import { loadConfig } from "../config.js";
import { createPool } from "../db/pool.js";
import { ProviderRegistry } from "../providers/registry.js";
import { createLocalEmbedder } from "../retrieval/embeddings.js";
import { PgRetriever } from "../retrieval/retriever.js";
import { EVALS_DIR } from "./paths.js";

// Usage: pnpm eval -- --provider=anthropic --max-cost=1 --ids=q01,q07
function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
}

async function main() {
  const config = loadConfig();
  const registry = new ProviderRegistry(config);
  const provider = registry.get(arg("provider") as ProviderName | undefined);
  const maxCost = Number(arg("max-cost") ?? 1);
  const ids = arg("ids")?.split(",");

  const all = JSON.parse(await readFile(path.join(EVALS_DIR, "questions.json"), "utf8")) as EvalItem[];
  const items = ids ? all.filter((q) => ids.includes(q.id)) : all;
  const pool = createPool(config.DATABASE_URL);
  const retriever = new PgRetriever(pool, config.EMBEDDINGS === "local" ? await createLocalEmbedder() : null);
  let ticket = 0;
  const agent = new SupportAgent(provider, retriever, { create: async () => ++ticket }, config.MAX_STEPS_PER_TURN);

  console.log(`Running ${items.length} questions on ${provider.name} (${provider.model}), spend cap $${maxCost}`);
  const rows: { item: EvalItem; pass: boolean; reason: string; reply: string; sources: string[]; handoff: boolean; costUsd: number; ms: number }[] = [];
  let spent = 0;
  for (const item of items) {
    if (spent >= maxCost) {
      console.log(`Stopped: reached the $${maxCost} cap.`);
      break;
    }
    const t0 = Date.now();
    const out = await agent.turn([], item.question, config.MAX_COST_PER_CONVERSATION_USD);
    const ms = Date.now() - t0;
    if (out.stop === "error") {
      // An API error (no credit, bad key, outage) is not a wrong answer: stop instead of scoring it.
      console.error(`Stopped at ${item.id}: the provider returned an error (see the log above). Nothing was scored for it.`);
      process.exitCode = 1;
      break;
    }
    spent += out.usage.costUsd;
    const s = scoreItem(item, { reply: out.reply, sources: out.sources, handoff: out.handoff });
    rows.push({ item, ...s, reply: out.reply, sources: out.sources.map((x) => (x.verified ? x.id : `${x.id} (not retrieved)`)), handoff: out.handoff, costUsd: out.usage.costUsd, ms });
    console.log(`${s.pass ? "PASS" : "FAIL"} ${item.id} [${item.expect}] ${s.reason}`);
  }
  await pool.end();

  const pct = (n: number, d: number) => (d === 0 ? "-" : `${Math.round((100 * n) / d)}%`);
  const byType = (["answer", "unknown", "handoff"] as const).map((t) => {
    const r = rows.filter((x) => x.item.expect === t);
    return `| ${t} | ${r.filter((x) => x.pass).length}/${r.length} | ${pct(r.filter((x) => x.pass).length, r.length)} |`;
  });
  const passed = rows.filter((r) => r.pass).length;
  const avgMs = rows.length ? Math.round(rows.reduce((a, r) => a + r.ms, 0) / rows.length) : 0;
  const date = new Date().toISOString().slice(0, 10);
  const failures = rows.filter((r) => !r.pass).map((r) => `- ${r.item.id} (${r.item.expect}): ${r.reason}. Q: "${r.item.question}"`);
  const md = [
    `# Eval: ${provider.name} / ${provider.model} (${date})`,
    "",
    `**${passed}/${rows.length} passed (${pct(passed, rows.length)})**. Total cost $${spent.toFixed(4)}, average ${avgMs} ms per question.`,
    "",
    "| Type | Passed | Rate |",
    "|---|---|---|",
    ...byType,
    "",
    "## Failures",
    failures.length ? failures.join("\n") : "None.",
    "",
  ].join("\n");

  const outDir = path.join(EVALS_DIR, "results");
  await mkdir(outDir, { recursive: true });
  // A run on some questions only gets its own file, so it never overwrites the full result.
  const base = `${provider.name}-${provider.model}${ids ? "-subset" : ""}`;
  await writeFile(path.join(outDir, `${base}.md`), md);
  await writeFile(path.join(outDir, `${base}.json`), JSON.stringify(rows, null, 2));
  console.log(`\n${md}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
