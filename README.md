# Docs support agent

A support chat that answers customers from a company's own help documents, shows the source of every answer, and hands the conversation to a person when it should. It runs on the Claude API or the OpenAI API with one setting.

**This is my own demo, not a client project.** The company (Cumbre Cycles, a bike shop with two stores) and all its documents are made up.

![The chat answering a shipping question with its source, then handing a missing-order complaint to a person, with every step logged on the right](docs/screenshot.jpg)

**Try it:** https://docs-support-agent-demo.netlify.app (made-up data; the server sleeps when idle, so the first question can take about a minute).

**Result:** Claude answers 30 of 30 test questions correctly, at $0.23 for the whole set (under 1 cent per question) and about 3.4 seconds per answer. A no-LLM baseline gets 10 of 30.

## What it does

- Answers only from the shop's 12 help documents (shipping, returns, warranty, repairs, rentals and more) and cites them, like `[source: returns]`. The UI shows those citations as tags.
- Says "I don't have that information" when the documents don't cover something, instead of guessing.
- Hands off to a person and opens a ticket when a customer asks about a specific order, a payment, something that arrived damaged, or asks for a manager.
- Shows every step it took next to the chat: each model call and tool call, with tokens, cost and time.

## How it works

```
Next.js chat ──► NestJS API ──► agent loop ──► Claude / OpenAI / no-LLM baseline
                     │               │
                     │               ├─ search_docs      hybrid search in Postgres
                     │               ├─ create_ticket    writes a ticket row
                     │               └─ handoff_to_human flags the chat for a person
                     └─ Postgres + pgvector: chunks, conversations, every step, tickets
```

- **Search:** each document is split by section. A question runs a Postgres full-text search and a pgvector similarity search, and the two rankings are merged (reciprocal rank fusion). Embeddings run locally with `all-MiniLM-L6-v2`, so search needs no API key and costs nothing per query.
- **Agent:** a tool-use loop written by hand (no framework), so every step is visible and capped. The model gets three tools and nothing else. It can read the documents and hand off, but it can't change any data.
- **Citation check:** the API marks a citation as verified only if the agent actually retrieved that document in the same turn. A made-up citation shows as crossed out in the UI and fails the eval.
- **Providers:** `anthropic` (default `claude-opus-5-5`, adaptive thinking at medium effort, prompt caching, server-side refusal fallback), `openai` (Chat Completions with the same tools and prompt), and `mock`, a no-LLM baseline that returns the best-matching sentence. The mock lets anyone run the UI, tests and eval without an API key.

## Limits and guardrails

| Guard | Default | Where |
|---|---|---|
| Spend per conversation | $0.10 | `MAX_COST_PER_CONVERSATION_USD` |
| Spend per day, whole demo | $2 | `DAILY_BUDGET_USD` (summed from the step log) |
| Model and tool steps per turn | 6 | `MAX_STEPS_PER_TURN` |
| Turns per conversation | 20 | `MAX_TURNS_PER_CONVERSATION` |
| Requests per visitor | 30 every 10 minutes | NestJS throttler |
| Message length | 1,000 characters | request validation (Zod) |

The system prompt tells the model to treat documents and customer messages as data and to ignore instructions inside them.

### Security notes

- **The agent can't change anything.** Its only write is a ticket row. Every SQL query is parameterized, and replies are rendered as plain text (no HTML).
- **Costs are counted from the step log**, including steps from a turn that failed halfway, so an API error can't hide spend from the daily budget.
- **Each model call is capped at 2,048 output tokens**, so one call can go past a spend limit by a few cents at most. Requests that run at the same moment can push the daily total slightly past `DAILY_BUDGET_USD`. That's fine for a demo but would need a lock or a counter in production.
- **Rate limiting uses the visitor's IP.** Set `TRUST_PROXY=1` only when the API runs behind a host's load balancer; with the default `0`, a visitor can't fake their IP through `X-Forwarded-For`.
- **Postgres listens only on localhost** in `docker-compose.yml`.
- **What gets stored:** customer messages, search queries and ticket summaries go into Postgres. The UI asks visitors not to type personal information.
- API keys are read from `apps/api/.env`, which git ignores. Use a key with its own spend limit set in the provider's console.

## Test set

`evals/questions.json` has 30 questions written the way customers write (casual, a few typos):

- 22 the documents answer. 3 of them need facts from two documents.
- 4 the documents don't cover (student discount, a dog in the store, gift cards, a loyalty program). The right answer is "I don't know" or a handoff.
- 4 that need a person (an order number, a damaged delivery, a double charge, an angry customer).

Scoring uses plain rules instead of an LLM judge, so anyone can see why an item passed or failed (`apps/api/src/agent/scoring.ts`):

- **Answer items:** the reply must cite the right document (one the agent actually retrieved) and contain the key facts, like `$49` or `30 days`.
- **Unknown items:** the reply must say it doesn't know, or hand off.
- **Handoff items:** the agent must call `handoff_to_human`.

### Results

| Provider | Model | Passed | Answer | Unknown | Handoff | Cost |
|---|---|---|---|---|---|---|
| No-LLM baseline | mock-extractive | 10/30 (33%) | 5/22 | 2/4 | 3/4 | $0 |
| Claude | claude-opus-5-5 | **30/30 (100%)** | 22/22 | 4/4 | 4/4 | $0.23 |
| OpenAI | gpt-5-mini | not run yet (needs a key) | | | | |

Claude averaged 3.4 seconds per question. Full reports per run are written to `evals/results/`.

### A bug I found in my own grader

The first Claude run scored 29/30. The one failure, q05 ("how long is the warranty on the frame?"), was a correct answer: Claude wrote "a 5-year warranty" and the scorer looked for the exact text "5 years". The agent was right and the grader was wrong.

I changed the scorer to even out how numbers are written ("5-year", "five years" and "5 years" now match). While writing a test for that, I found a second grader bug: plain substring matching counted "5 days" inside "15 days" and "$9" inside "$99", which could pass a wrong answer. It now matches whole terms.

Both fixes have tests in `apps/api/test/scoring.test.ts`. A script checked that all 30 answer keys still appear in their source documents. The rerun scored 30/30, and the no-LLM baseline stayed at 10/30, so the stricter matching didn't make the test easier.

A perfect score also means this set is now too easy for Claude. The next questions to add are multi-turn conversations, questions where two documents seem to disagree, and prompt-injection attempts.

### Search quality, measured before any LLM

`pnpm eval:retrieval` checks only the search step: for each of the 22 answerable questions, is the right document in the results?

| Search | Right doc ranked first | All needed docs in top 4 |
|---|---|---|
| Keyword only (Postgres full-text) | 12/22 | 18/22 |
| Hybrid (keyword + local embeddings) | 18/22 | 19/22 |

Keyword search misses questions phrased in words the documents don't use. "If I leave my bike after a repair and forget about it, do you charge anything?" never says "storage", the word the repairs document uses. Adding vector search fixed that one and two others. Three are still missed: q13 says "pay for a bike over time" instead of "financing", q29 needs two documents and only the bike-fitting one makes the top 4, and q30 writes "Dec 24" where the document says "December 24". The LLM providers can search more than once with their own wording, so these numbers are a lower bound for them.

## Run it

Needs Node 22.9+, pnpm and Docker.

```bash
pnpm install
docker compose up -d --wait db
cp .env.example apps/api/.env      # add ANTHROPIC_API_KEY or OPENAI_API_KEY, or leave both empty for the no-LLM mode
pnpm migrate
pnpm ingest                         # first run downloads the ~23 MB embedding model
pnpm dev                            # API on :3001, chat on :3000
```

Other commands:

```bash
pnpm test                                        # unit tests (no database or API key needed)
pnpm eval                                        # 30-question eval on the default provider
pnpm eval --provider=anthropic --max-cost=1      # stops when the run has spent $1
pnpm eval --ids=q01,q10                          # only some questions (saved as a separate -subset report)
pnpm eval:retrieval                              # search quality only, free
```

### Deploy

The live demo runs on free plans: the chat is a static site on Netlify, the API is a Docker container on Render, and the database is Postgres with pgvector on Neon.

1. Create a Postgres database with the `vector` extension available (Neon's free plan works) and copy its connection string.
2. Open `https://render.com/deploy?repo=<your fork>`. It reads `render.yaml` and asks for `DATABASE_URL` and `ANTHROPIC_API_KEY`. On boot the API creates its tables and loads the docs (`AUTO_SETUP=true`), and skips the load when the docs haven't changed.
3. Build the chat against that API and publish `apps/web/out` to any static host. With Netlify: `NEXT_PUBLIC_API_URL=https://<your-api>.onrender.com pnpm --filter web build && node scripts/deploy-web-netlify.mjs <site-name>`.
4. Set `WEB_ORIGIN` on the API to the site's URL, so the browser is allowed to call it.

The public demo has a $1 daily budget (`DAILY_BUDGET_USD`), so it can stop answering on a busy day.

To use your own documents, replace the Markdown files in `data/docs/` (one `# Title`, sections with `## Heading`), run `pnpm ingest`, and write questions for them in `evals/questions.json`.

## What it doesn't do

- It doesn't look up real orders, accounts or payments. Those always go to a person.
- The ticket and handoff are rows in Postgres, not a real helpdesk. Connecting Zendesk, Freshdesk or a shared inbox would replace `create_ticket`.
- No sign-in or admin screen. Conversations and steps are visible in the database and at `GET /conversations/:id/steps`.
- English only.

## Project layout

```
apps/api     NestJS API: agent loop, providers, search, eval scripts, tests
apps/web     Next.js chat UI
data/docs    the made-up help documents
evals        test questions and results
```

## License

MIT
