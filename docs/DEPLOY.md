# Deploying DocMind

DocMind runs on a single small server with Docker Compose. A VPS with 2 vCPUs and 4 GB RAM is
enough for a demo or a small team (DigitalOcean, Hetzner, Lightsail, etc.).

`docker-compose.prod.yml` runs everything behind [Caddy](https://caddyserver.com/), which serves
the React app, proxies `/api` to Laravel (with streaming), and gets an HTTPS certificate
automatically.

## 1. Prepare the server

- Point a domain (or subdomain) at the server's IP with an `A` record.
- Open ports 80 and 443.
- Install Docker and the Compose plugin.

## 2. Configure

```bash
git clone https://github.com/NikhilAhir03/docmind-rag && cd docmind-rag
cp .env.prod.example .env
```

Fill in `.env`:

| Variable | How to get it |
|---|---|
| `DOMAIN` | e.g. `docmind.example.com` |
| `APP_KEY` | `echo "base64:$(openssl rand -base64 32)"` |
| `DB_PASSWORD`, `S3_SECRET_ACCESS_KEY`, `AI_SERVICE_SECRET` | `openssl rand -hex 24` each |
| `EMBEDDING_PROVIDER`, `LLM_PROVIDER`, `LLM_MODEL`, API key | Your model provider (see below) |
| `LLM_PRICE_INPUT_PER_MTOK`, `LLM_PRICE_OUTPUT_PER_MTOK` | Your provider's pricing page, in USD per 1M tokens |

## 3. Start

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
```

Open `https://<your domain>`, create an account and upload a document.

## Choosing models

| Setup | `.env` | Notes |
|---|---|---|
| Free, offline | `EMBEDDING_PROVIDER=local`, `LLM_PROVIDER=local` | Keyword-style retrieval and quoted answers. Good for demos without keys. |
| OpenAI | `EMBEDDING_PROVIDER=openai`, `LLM_PROVIDER=openai`, `LLM_MODEL=…`, `OPENAI_API_KEY=…` | `text-embedding-3-small` at 1536 dims is the default embedding model. |
| Anthropic + OpenAI embeddings | `LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY=…`, plus the OpenAI embedding settings | Anthropic has no embeddings API, so pair it with another embedding provider. |
| Fully self-hosted | `EMBEDDING_PROVIDER=ollama`, `EMBEDDING_DIMENSIONS=768`, `LLM_PROVIDER=ollama`, `LLM_MODEL=…` | Run Ollama on the host or a GPU box and set `OLLAMA_BASE_URL`. |

Changing the embedding model or its dimensions requires re-indexing:

```bash
docker compose -f docker-compose.prod.yml exec postgres psql -U docmind -c "DROP TABLE document_chunks"
docker compose -f docker-compose.prod.yml restart ai
# then re-upload documents (or re-queue them from Laravel)
```

## Operations

- **Logs:** `docker compose -f docker-compose.prod.yml logs -f laravel ai queue`
- **Backups:** dump Postgres daily (`pg_dump`) and back up the `miniodata` volume, or use a managed
  S3 bucket by setting `S3_ENDPOINT` and the keys.
- **Stuck uploads:** the scheduler runs `documents:retry-stale` every 5 minutes.
- **Costs:** every answer stores its token usage and cost; users see theirs in the top bar and at
  `GET /api/usage`. Tune `QUESTIONS_PER_DAY` and `QUESTIONS_PER_MINUTE` to cap spend.
- **Scaling:** `php artisan serve` with 4 workers is fine for small teams. For more traffic, swap the
  Laravel container for PHP-FPM or Octane, and run more `queue` and `ai` replicas.
