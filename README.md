# DocMind

Upload your documents, ask questions about them, and get answers with citations to the exact page they came from.

DocMind is a retrieval-augmented generation (RAG) platform built as two services:

| Part | Stack | Responsibility |
|---|---|---|
| `apps/laravel` | Laravel 12, Sanctum, Redis queues | Users and auth, file uploads to S3, background jobs, usage limits |
| `apps/ai` | NestJS, Postgres + pgvector | Text extraction, chunking, embeddings, retrieval, LLM answers |
| `apps/web` | React + Vite + TypeScript | Upload documents and chat with them |

```
React ──▶ Laravel ──(signed HTTP)──▶ NestJS AI service ──▶ LLM API
              │                            │
              └──────▶ Postgres + pgvector ◀┘
```

The two backends talk over internal REST. Every request is signed with HMAC-SHA256
(`X-DocMind-Timestamp` + `X-DocMind-Signature`), with a 5-minute window against replays.
The same test vector is checked in both the PHP and TypeScript test suites, so the two
implementations can't drift apart.

## Getting started

You need Docker. PHP and Node are optional.

```bash
# 1. One-time: install the Laravel framework around the app code
./scripts/bootstrap-laravel.sh

# 2. Start everything
docker compose up --build
```

| Service | URL |
|---|---|
| Web app | http://localhost:5173 |
| Laravel API | http://localhost:8000/api |
| AI service health | http://localhost:3000/health |
| MinIO console | http://localhost:9001 (docmind / docmind-secret) |

Register an account in the web app and upload a PDF. Its status moves from
**uploaded** to **processing** once the queue worker hands it to the AI service.

## Running tests

```bash
cd apps/ai && npm test && npm run test:e2e   # NestJS: HMAC + ingest endpoint
cd apps/web && npm run build                  # React: type-check + build
cd apps/laravel && php artisan test           # Laravel: auth, uploads, jobs, signed callbacks
```

## API

| Method | Path | Auth | |
|---|---|---|---|
| POST | `/api/register` | – | Create account, returns token |
| POST | `/api/login` | – | Returns token |
| GET | `/api/me` | Bearer | Current user |
| POST | `/api/logout` | Bearer | Revoke token |
| GET | `/api/documents` | Bearer | List your documents |
| POST | `/api/documents` | Bearer | Upload (`file`: pdf, docx, txt, md; max 20 MB) |
| GET | `/api/documents/{id}` | Bearer | One document |
| DELETE | `/api/documents/{id}` | Bearer | Delete document and file |
| POST | `/api/internal/documents/{id}/status` | HMAC | AI service reports progress |

AI service: `GET /health`, `POST /ingest` (HMAC-signed).

## Roadmap

- [x] **Week 1** – Monorepo, Docker, auth, uploads, queue, signed service-to-service calls, pgvector schema
- [ ] **Week 2** – Ingestion: extract PDF/DOCX text, chunk, embed, store in pgvector, report back to Laravel
- [ ] **Week 3** – Retrieval + answers: hybrid search, reranking, streamed answers with page citations
- [ ] **Week 4** – Chat UI with streaming and clickable citations
- [ ] **Week 5** – Evaluation: question set with known answers, retrieval hit-rate and answer accuracy in this README
- [ ] **Week 6** – Rate limiting, cost tracking, deployment, demo GIF

## License

MIT
