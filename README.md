# AI Support Assistant

[![CI](https://github.com/rakeshpathania/ai-support-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/rakeshpathania/ai-support-assistant/actions/workflows/ci.yml)

A customer-support assistant built on retrieval-augmented generation (RAG). It answers questions from a help center stored in PostgreSQL with pgvector, streams its answers over Server-Sent Events, cites the passages it used, and calls tools to look up a customer's orders or open a ticket for the human team.

Built with NestJS, PostgreSQL 16 + pgvector, and Claude (`claude-opus-5-5`) through the official Anthropic SDK. The whole stack also runs offline, with a deterministic mock model and local embeddings, so the tests and the retrieval eval need no API key.

The help-center content is a fictional company, "Acme Cloud", in `seed-data/kb/`.

## Live demo

**Link coming soon.** Once it's deployed, the demo URL opens a chat box where you can ask the assistant questions as one of two demo customers, plus copy-paste `curl` examples. The public demo key is `demo-public-key`.

The demo runs in demo mode: a built-in stand-in model picks a tool and quotes the help center, so it uses the same tool loop, streaming and citations as the Claude integration without an API key. Visitors can't change the help center (`DEMO_MODE=true`). It runs on free hosting, so it sleeps when idle and the first request can take up to a minute.

## What it does

```
POST /chat  {"message": "My custom domain has been stuck on Pending for hours"}

event: conversation   {"id":"3290fcd8-..."}
event: tool_call      {"name":"search_knowledge_base","input":{"query":"custom domain pending"}}
event: tool_result    {"name":"search_knowledge_base","isError":false}
event: text           {"delta":"That usually means "}
event: text           {"delta":"an old AAAA record is blocking the certificate [1]. ..."}
event: sources        {"sources":[{"n":1,"title":"Custom domains and SSL","heading":"... > Domain not working","source":"help/domains-and-ssl"}]}
event: done           {"stopReason":"end_turn","model":"claude-opus-5-5","usage":{...}}
```

- **Hybrid retrieval.** Each question runs a pgvector cosine search (HNSW index) and a Postgres full-text search in parallel, then merges them with Reciprocal Rank Fusion. Keyword search catches exact terms like error codes (`BLD-104`) and plan names; vectors catch paraphrases.
- **Grounded answers with citations.** The model answers only from retrieved passages and cites them as `[n]`. The `sources` event lists only the passages the answer actually cites.
- **Tool calls.** `search_knowledge_base`, `get_order_status` and `create_support_ticket`. Every tool input is validated with zod before it runs.
- **Streaming.** Text deltas stream as they are generated. Client disconnects abort the upstream request.
- **Conversations.** The exact Messages API history (including thinking and tool blocks) is stored as JSONB and replayed unchanged on the next turn, with optimistic locking so two tabs can't interleave a conversation.
- **Answer-quality evals.** A retrieval eval runs in CI and fails the build if quality drops. An answer eval runs the full loop against Claude, with an optional LLM judge for groundedness.

## Architecture

```mermaid
flowchart LR
  C[Client / chat widget] -- "POST /chat (SSE)" --> API[NestJS API]
  API -- tool loop --> LLM[Claude<br/>claude-opus-5-5]
  API --> T{Tools}
  T -- search_knowledge_base --> R[Hybrid retriever]
  R -- "vector (HNSW)" --> PG[(Postgres + pgvector)]
  R -- "full-text (GIN)" --> PG
  T -- get_order_status --> PG
  T -- create_support_ticket --> PG
  ING["POST /kb/documents"] --> CH[Markdown chunker] --> EMB[Embedder<br/>Voyage or local] --> PG
```

### Ingestion

`POST /kb/documents` takes a markdown document with a stable `source` key.

1. The chunker splits by heading, keeps the heading path with each chunk ("Billing > Refunds"), packs paragraphs up to `CHUNK_MAX_CHARS`, and overlaps consecutive chunks by `CHUNK_OVERLAP_CHARS` so an answer that straddles a boundary is still retrievable.
2. Chunks are embedded with title and heading included, in batches.
3. The document and its chunks are replaced in one transaction. A content hash (which includes the embedder name) skips unchanged documents and re-embeds everything when you switch embedding providers.

### The chat loop

`ChatService.runTurn` drives a manual agent loop over the streaming Messages API:

- Checks `stop_reason` before using the content of any response.
- `tool_use`: validates each call, runs it, feeds `tool_result` blocks back, and loops (up to `LLM_MAX_TOOL_ROUNDS`).
- `pause_turn`: continues without adding a user message.
- `refusal`: discards the partial turn and tells the client.
- `max_tokens` with a tool call: never runs the tool, because its input may be truncated.
- The turn is saved only when it finishes cleanly, so the stored history never holds a tool call without its result.

### Claude integration details

| Setting | Value | Why |
| --- | --- | --- |
| Model | `claude-opus-5-5` (env `ANTHROPIC_MODEL`) | Current default Opus model |
| Thinking | not sent | Always on for this model; `effort` controls depth |
| Effort | `medium` by default (env `LLM_EFFORT`) | Set explicitly; raise to `high` for harder support domains |
| Prompt caching | top-level `cache_control: {type: "ephemeral"}` | System prompt and tool list are byte-stable, so repeat turns read the prefix from cache |
| Refusal fallback | `fallbacks: "default"` with beta `server-side-fallback-2026-07-01` | If a safety classifier declines a request, the API re-runs it on Anthropic's recommended fallback model instead of failing |
| Tool streaming | `eager_input_streaming: true` on every tool | Tool input streams as it is generated; inputs are validated with zod before running |
| Tool choice | `auto` | Forced tool choice is not supported on this model; the system prompt steers tool use |

After a mid-output fallback, `contentForReplay` follows the API's replay rules: thinking and tool-use blocks before the `fallback` boundary are dropped, and the boundary block stays in place.

Embeddings come from [Voyage AI](https://www.voyageai.com/) (`voyage-3.5`, 1024 dimensions) because the Claude API has no embeddings endpoint. The default `local` embedder is a deterministic feature-hashing model so everything runs without keys; it has no semantic knowledge, and hybrid search with keyword matching covers most of the gap on this small corpus.

## Security

- **API key** in `x-api-key` on every endpoint except `/health`, compared in constant time.
- **Customer scoping.** The calling backend asserts the signed-in customer in `x-customer-id`. Order lookups and tickets are scoped to that customer in SQL, so the model can't read another customer's orders even if a prompt tries to make it. Another customer's conversation returns the same 404 as a missing one.
- **Prompt injection.** Retrieved passages and tool results are treated as data; the system prompt tells the model to ignore instructions inside them, and the tools themselves enforce the scoping above, so a successful injection still can't cross accounts.
- **Input validation.** DTOs reject unknown fields; tool inputs are validated with zod; order ids must match `ORD-\d+`.
- **No secrets in the repo.** Keys come from the environment; `.env.example` has placeholders only. CI uses the mock model and local embeddings, so it never calls a paid API.

## Running it

### Docker Compose (offline, no keys needed)

```bash
docker compose up --build
```

This starts Postgres with pgvector, runs the migrations, seeds the help center and two demo customers' orders, and starts the API on port 3000.

```bash
curl -N localhost:3000/chat \
  -H 'x-api-key: dev-key-1' -H 'x-customer-id: cust_alice' -H 'content-type: application/json' \
  -d '{"message":"How long are daily backups kept on the Pro plan?"}'

# Continue the conversation
curl -N localhost:3000/chat -H 'x-api-key: dev-key-1' -H 'x-customer-id: cust_alice' \
  -H 'content-type: application/json' -d '{"conversationId":"<id from the first event>","message":"Where is ORD-10042?"}'

# See what retrieval returns for a query
curl 'localhost:3000/kb/search?q=refund%20to%20my%20card&k=3' -H 'x-api-key: dev-key-1'
```

### With Claude and Voyage

Create a `.env` from `.env.example` and set:

```bash
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=...        # or sign in with `ant auth login` when running outside Docker
EMBEDDINGS_PROVIDER=voyage
VOYAGE_API_KEY=...
```

Then `docker compose up --build`. Switching the embedder re-embeds the help center on the next seed.

### Without Docker

```bash
npm ci
docker run -d -p 5432:5432 -e POSTGRES_USER=app -e POSTGRES_PASSWORD=app -e POSTGRES_DB=support pgvector/pgvector:pg16
npm run migrate:dev && npm run seed:dev
npm run dev
```

## API

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/chat` | Body `{message, conversationId?}`, header `x-customer-id`. Streams SSE events: `conversation`, `text`, `tool_call`, `tool_result`, `fallback`, `sources`, `done`, `error` |
| `GET` | `/chat/conversations/:id` | Text transcript of one of the customer's conversations |
| `POST` | `/kb/documents` | Body `{source, title, content}` (markdown). Creates, replaces or skips (`unchanged`) |
| `GET` | `/kb/documents` | Documents with chunk counts |
| `DELETE` | `/kb/documents/:id` | Removes a document and its chunks |
| `GET` | `/kb/search?q=&k=` | Debug view of hybrid retrieval |
| `GET` | `/` | Demo page with a chat box and examples, no auth |
| `GET` | `/health` | Database check, no auth |

`error` events carry a `code`: `refused`, `truncated`, `too_many_tool_calls`, `conflict`, `upstream_error` or `aborted`.

## Tests and evals

```bash
npm test                 # 43 unit tests
npm run test:e2e         # 10 end-to-end tests against real Postgres + pgvector (DATABASE_URL)
npm run eval:retrieval   # retrieval quality on the golden set; fails below EVAL_MIN_HIT_AT_5 (default 0.9)
npm run eval:answers     # full answer-quality eval (calls the Claude API when LLM_PROVIDER=anthropic)
```

Unit tests cover the chunker, RRF, both embedders, the replay rules after a fallback, tool validation and customer scoping, the request the Anthropic provider sends, and every branch of the chat loop (tool rounds, `pause_turn`, refusal, truncated tool calls, the tool-round cap, optimistic-lock conflicts, upstream errors). The end-to-end suite boots the real app against pgvector and checks ingestion, hybrid search, the SSE stream, multi-turn persistence, cross-customer isolation, tickets and validation.

### Retrieval eval

`evals/golden-set.json` has 22 real-world phrasings of customer questions, each tagged with the document that answers it and the facts a correct answer must state. With the offline local embedder:

| Retriever | hit@1 | hit@3 | hit@5 | MRR |
| --- | --- | --- | --- | --- |
| Vector only | 90.9% | 95.5% | 100% | 0.941 |
| Keyword only | 95.5% | 100% | 100% | 0.977 |
| **Hybrid (RRF)** | **95.5%** | **100%** | **100%** | **0.977** |

CI runs this on every push.

### Answer eval

`npm run eval:answers` sends each golden question through the real chat loop and checks that the model searched before answering, cited a passage, and stated the key facts. With `EVAL_JUDGE=1`, a second Claude call (structured JSON output) checks that every claim in the answer is supported by the retrieved passages. It calls the paid API, so it is not part of CI.

## Deploy your own demo

The repo includes a [Render Blueprint](render.yaml) for a free deployment: one web service on Render and a free Postgres database on [Neon](https://neon.com), which supports pgvector.

1. On Neon, create a project (region AWS US East to match the Blueprint). Copy its connection string with **connection pooling turned off**; the migration runner holds a session-level advisory lock, which a transaction pooler can't keep.
2. On Render, choose **New > Blueprint**, connect this repository and paste the Neon string as `DATABASE_URL` when asked.
3. On each start, Render runs the migrations (which enable pgvector), seeds the help center and the demo orders (unchanged articles are skipped), then starts the API.

The Blueprint uses the stand-in model and local embeddings, so it needs no paid keys. To use Claude, set `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` in the Render dashboard. A public demo with a real key costs money per question, so put a spending limit on the key first.

## Configuration

See `.env.example` for every variable. The main ones:

| Variable | Default | |
| --- | --- | --- |
| `LLM_PROVIDER` | `mock` | `anthropic` to use Claude |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | |
| `LLM_EFFORT` | `medium` | `low` to `max` |
| `LLM_MAX_TOOL_ROUNDS` | `6` | Cap on tool calls per user turn |
| `EMBEDDINGS_PROVIDER` | `local` | `voyage` for real embeddings |
| `CHUNK_MAX_CHARS` / `CHUNK_OVERLAP_CHARS` | `800` / `120` | |
| `RETRIEVAL_TOP_K` / `RETRIEVAL_CANDIDATES` | `5` / `20` | Passages returned / candidates per retriever before fusion |
| `DEMO_MODE` | `false` | `true` refuses changes to the help center (`403`), for a public demo |
| `DEMO_API_KEY` | unset | Key the demo page's chat box sends; must also be in `API_KEYS` |

## Project layout

```
src/
  chat/         chat loop, SSE controller, tools, system prompt, conversation storage
  kb/           chunker, hybrid retrieval, RRF, ingestion endpoints
  llm/          Anthropic provider, offline mock, replay rules after a fallback
  embeddings/   Voyage and local feature-hashing embedders
  support/      orders and tickets (customer-scoped)
  database/     migration runner and SQL migrations
evals/          golden set, retrieval eval, answer eval
seed-data/kb/   fictional help-center articles
test/           unit and end-to-end tests
```

## License

MIT
