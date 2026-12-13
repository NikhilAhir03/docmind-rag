# DocMind

[![CI](https://github.com/NikhilAhir03/docmind-rag/actions/workflows/ci.yml/badge.svg)](https://github.com/NikhilAhir03/docmind-rag/actions/workflows/ci.yml)
[![Full stack](https://github.com/NikhilAhir03/docmind-rag/actions/workflows/stack.yml/badge.svg)](https://github.com/NikhilAhir03/docmind-rag/actions/workflows/stack.yml)
[![Model providers](https://github.com/NikhilAhir03/docmind-rag/actions/workflows/providers.yml/badge.svg)](https://github.com/NikhilAhir03/docmind-rag/actions/workflows/providers.yml)

Upload your documents, ask questions about them, and get answers that cite the exact page and
passage they came from.

![DocMind: a conversation with cited answers and the source passage open](docs/screenshot.png)

DocMind is a retrieval-augmented generation (RAG) platform built as two services: a **Laravel**
app that owns users, files, conversations and costs, and a **NestJS** AI service that owns
extraction, embeddings, search and answer generation. They talk over signed internal HTTP.

It runs **fully offline by default** (no API keys), and switches to OpenAI, Anthropic or Ollama
with a few environment variables.

## Features

- **Upload** PDF, Word (DOCX), Markdown and text files, up to 20 MB each.
- **Page-accurate citations:** chunks never cross a page boundary, so every `[n]` in an answer
  opens the exact passage and page number it came from.
- **Hybrid search:** pgvector cosine similarity plus Postgres full-text search, merged with
  Reciprocal Rank Fusion. Exact terms like error codes (`E-204`) aren't lost in embeddings.
- **Citations even when the model forgets them:** if an answer comes back without `[n]` markers,
  each sentence is matched to the passage it came from and cited automatically.
- **Streaming answers** from the model to the browser through Laravel (server-sent events), with a
  Stop button that also stops the model call.
- **Conversations** over a chosen set of documents, with follow-up questions that use earlier turns.
- **Pluggable models:** OpenAI, Anthropic and Ollama for answers; OpenAI and Ollama for embeddings;
  plus offline providers for development, CI and demos.
- **Cost control:** token usage and cost are stored for every answer. Per-user limits: questions
  per minute, questions per day, number of documents. `GET /api/usage` shows each user their usage.
- **Reliability:** queued ingestion with retries, a scheduled job that re-sends stuck uploads, and
  user-friendly error messages for damaged, empty or password-protected files.
- **Measured quality:** an evaluation harness with 31 questions (including unanswerable ones)
  that runs in CI.

## Architecture

```
                        ┌──────────────────────────── Laravel 12 ─────────────────────────────┐
 React (Vite, TS) ────▶ │ Sanctum auth · uploads to S3 · conversations · limits · cost tracking│
   streamed answers ◀── │ Redis queue (ProcessDocument) · scheduler (documents:retry-stale)     │
                        └───────────────┬───────────────────────────────▲─────────────────────┘
                          signed /ingest, /ask (SSE),       signed status callback
                          DELETE /documents/:id/chunks                  │
                        ┌───────────────▼──────────────── NestJS ───────┴─────────────────────┐
                        │ extract (PDF per page, DOCX, MD) → chunk → embed → pgvector          │
                        │ hybrid search (vector + full-text, RRF) → prompt → LLM stream        │
                        └───────────────┬─────────────────────────────┬───────────────────────┘
                                        ▼                             ▼
                          Postgres 17 + pgvector (HNSW)      OpenAI · Anthropic · Ollama · local
```

| Part | Stack | Responsibility |
|---|---|---|
| [`apps/laravel`](apps/laravel) | Laravel 12, Sanctum, Redis, S3 (SeaweedFS locally) | Users and auth, uploads, conversations, streaming proxy, limits, cost tracking |
| [`apps/ai`](apps/ai) | NestJS 12, Postgres + pgvector | Text extraction, chunking, embeddings, hybrid retrieval, prompts, LLM streaming |
| [`apps/web`](apps/web) | React 19, Vite, TypeScript | Upload, conversations, streamed answers, clickable citations |
| [`eval`](eval) | Sample corpus + 31 questions | Retrieval and answer quality measurement |

**Why two services?** Laravel is strong at the product side (auth, validation, queues, billing
data), and Node's streaming and async I/O suit the AI pipeline. Every request between them is
signed with HMAC-SHA256 (`X-DocMind-Timestamp` + `X-DocMind-Signature`) and must be under 5
minutes old. Both test suites check the same signature test vector, so the PHP and TypeScript
implementations can't drift apart.

## How a question is answered

1. Laravel checks ownership and the user's limits, saves the question and sends the AI service the
   question, the conversation's ready documents and the last few turns.
2. The AI service embeds the question. A short follow-up like "and in Portugal?" is first combined
   with the previous question.
3. Hybrid search ranks chunks by vector similarity and by full-text match, and fuses the two
   rankings (RRF). The top passages become numbered sources.
4. The model is told to answer only from those sources, cite each fact as `[n]`, treat source text
   as data (not instructions), and say "I couldn't find that in your documents" when it can't.
5. Tokens stream back through Laravel to the browser. If the model didn't cite anything, the AI
   service attributes each sentence to its best-matching source. Laravel saves the answer with only
   the sources it actually cites, plus token counts and cost.

## Getting started

You need Docker. PHP and Node are optional.

```bash
git clone https://github.com/NikhilAhir03/docmind-rag && cd docmind-rag
./scripts/bootstrap-laravel.sh      # installs PHP dependencies (uses Docker if PHP isn't installed)
docker compose up --build
```

| Service | URL |
|---|---|
| Web app | http://localhost:5173 |
| Laravel API | http://localhost:8000/api |
| AI service health | http://localhost:3000/health |
| S3 storage (SeaweedFS) | http://localhost:8333 (keys: docmind / docmind-secret) |

Create an account, upload one of the files in [`eval/corpus`](eval/corpus), and ask a question.

**Using a real model:** create a `.env` next to `docker-compose.yml`:

```bash
EMBEDDING_PROVIDER=openai
LLM_PROVIDER=openai            # or anthropic / ollama
LLM_MODEL=<a current model name from your provider's docs>
OPENAI_API_KEY=sk-...
LLM_PRICE_INPUT_PER_MTOK=...   # from the provider's pricing page, for cost tracking
LLM_PRICE_OUTPUT_PER_MTOK=...
```

All options are documented in [`apps/ai/.env.example`](apps/ai/.env.example) and
[`apps/laravel/.env.example`](apps/laravel/.env.example).

## Evaluation

[`eval/questions.json`](eval/questions.json) has 31 questions over three fictional documents in
different formats: a 5-page PDF handbook, a Markdown product guide and a Word FAQ. 28 questions
have a known answer, page and supporting passage. 3 can't be answered from the documents, to test
whether the system admits it. Every question searches **all** documents.

```bash
cd apps/ai
TEST_DATABASE_URL=postgres://... npm run eval                       # offline providers
EMBEDDING_PROVIDER=openai LLM_PROVIDER=openai LLM_MODEL=... OPENAI_API_KEY=... \
  TEST_DATABASE_URL=postgres://... npm run eval -- --out ../../eval/results/openai.json
```

Results from CI (GitHub Actions). The offline baseline has no model at all: hashed embeddings, and
answers made by quoting the best-matching sentences. The second column runs real open models through
Ollama: `nomic-embed-text` embeddings and the small `qwen2.5:1.5b` chat model.

| Metric | Offline baseline | Ollama: nomic-embed-text + qwen2.5:1.5b |
|---|---|---|
| Right passage ranked 1st (hit@1) | 89% | 93% |
| Right passage in top 5 (hit@5) | 100% | 100% |
| Mean reciprocal rank | 0.93 | 0.96 |
| Answer contains the expected facts | 82% | 68–75% |
| Answer cites a correct passage | 93% | 79–82% |
| Says "not found" for unanswerable questions | 67% (2 of 3) | 100% (3 of 3) |

The Ollama column is a range because it's measured three times, once through each client
(Ollama's native API, and the OpenAI and Anthropic clients via Ollama's compatible APIs). A
1.5B-parameter model is chosen to keep CI fast and free; larger models should do much better on
answers. To measure one, run the command above with your provider, or set the repository secrets
described below.

Caveat: 31 questions over 3 short documents is a small benchmark. It's good for catching
regressions, but it doesn't prove quality on large or messy document sets.

## Tests

| Suite | What it covers | Command |
|---|---|---|
| AI unit (35) | Chunking, extraction of all formats, embeddings, prompts, citation attribution, offline answerer, SSE parsing, HMAC | `cd apps/ai && npm test` |
| AI e2e (11) | Signed HTTP API; **full pipeline on real pgvector**: PDF → chunks on all 5 pages → signed callback → streamed answer citing page 2 | `npm run test:e2e` (needs `TEST_DATABASE_URL`) |
| Laravel (32) | Auth, uploads and limits, ownership, signed jobs and callbacks, streaming relay, citations, cost, daily quota, usage, stale-upload retry | `cd apps/laravel && php artisan test` |
| Web (5) | SSE parser, citation rendering, cost formatting | `cd apps/web && npm test` |
| Full stack | `docker compose up --build`, then [`scripts/smoke-test.sh`](scripts/smoke-test.sh) through the API and through the web app's proxy: register, upload, processing, streamed cited answer, usage, delete removes vectors | `./scripts/smoke-test.sh` |
| Providers | The evaluation through every model client with real HTTP calls (see below) | `npm run eval` with provider settings |

### What CI runs

| Workflow | Runs |
|---|---|
| **CI** | All unit and e2e tests (Postgres + pgvector service), the web build, and the offline evaluation with quality gates (hit@5 ≥ 95%, answers ≥ 75%) |
| **Full stack** | Builds and starts all 8 containers and runs the smoke test twice |
| **Model providers** | Installs Ollama and runs the evaluation through Ollama's native API, the OpenAI client and the Anthropic client (via Ollama's compatible APIs). No keys needed. |

**Testing against the real OpenAI and Anthropic APIs:** in the repository settings, add the
secrets `OPENAI_API_KEY` (and `ANTHROPIC_API_KEY`), and the variables `OPENAI_MODEL` (and
`ANTHROPIC_MODEL`) with current model names. The Model providers workflow then also runs the
evaluation against the real APIs. The Anthropic run uses OpenAI for embeddings, since Anthropic has no
embeddings API. Without these settings, those steps are skipped.

## API

| Method | Path | Auth | |
|---|---|---|---|
| POST | `/api/register`, `/api/login` | – | Returns a bearer token |
| GET | `/api/me` · POST `/api/logout` | Bearer | |
| GET / POST | `/api/documents` | Bearer | List / upload (`file`: pdf, docx, txt, md) |
| GET / DELETE | `/api/documents/{id}` | Bearer | Show / delete (also removes its vectors) |
| GET / POST | `/api/conversations` | Bearer | List / create with `document_ids` |
| GET / DELETE | `/api/conversations/{id}` | Bearer | With documents and messages |
| POST | `/api/conversations/{id}/messages` | Bearer | Ask; streams `sources`, `token`, `done` / `error` events |
| GET | `/api/usage` | Bearer | Questions today vs. limit; tokens and cost this month |
| POST | `/api/internal/documents/{id}/status` | HMAC | AI service reports ingestion results |

AI service (all HMAC-signed except health): `POST /ingest`, `POST /ask` (SSE),
`DELETE /documents/{id}/chunks`, `GET /health`.

## Deployment

[`docker-compose.prod.yml`](docker-compose.prod.yml) runs the whole stack on one VPS behind Caddy,
with automatic HTTPS. See [docs/DEPLOY.md](docs/DEPLOY.md).

## Project status

- [x] Monorepo, Docker, auth, uploads, queue, signed service-to-service calls
- [x] Ingestion: PDF/DOCX/MD extraction, page-aware chunking, embeddings, pgvector
- [x] Hybrid retrieval and streamed, cited answers with four LLM providers
- [x] Chat UI with streaming, Stop, and clickable citations
- [x] Evaluation harness with results in CI
- [x] Rate limits, daily quotas, cost tracking, production deployment setup

Ideas for next steps: OCR for scanned PDFs, a reranking model, Laravel Octane for higher
concurrency, and sharing conversations within a team.

## License

MIT
