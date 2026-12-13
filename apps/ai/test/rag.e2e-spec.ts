import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { sign, verify } from '../src/auth/hmac.js';
import { DatabaseService } from '../src/database/database.service.js';

/**
 * Full pipeline against a real Postgres + pgvector database, with local
 * (offline) embeddings and the extractive answerer:
 * signed /ingest -> extract -> chunk -> embed -> pgvector -> signed callback,
 * then signed /ask -> hybrid search -> streamed, cited answer.
 *
 * Runs when TEST_DATABASE_URL is set (CI provides a pgvector service).
 */
const DB = process.env.TEST_DATABASE_URL;
const SECRET = 'rag-e2e-secret';
const DOC_ID = 900_001;

describe.skipIf(!DB)('RAG pipeline (e2e, real pgvector)', () => {
  let app: INestApplication;
  let callbackServer: Server;
  let callbackUrl: string;
  const callbacks: { body: Record<string, unknown>; validSignature: boolean }[] = [];

  beforeAll(async () => {
    Object.assign(process.env, {
      AI_SERVICE_SECRET: SECRET,
      DATABASE_URL: DB,
      STORAGE_DRIVER: 'local',
      LOCAL_STORAGE_ROOT: resolve(__dirname, '../../../eval/corpus'),
      EMBEDDING_PROVIDER: 'local',
      EMBEDDING_DIMENSIONS: '1536',
      LLM_PROVIDER: 'local',
      CHUNK_MAX_TOKENS: '150',
      CHUNK_OVERLAP_TOKENS: '30',
    });

    // Stand-in for Laravel's signed status endpoint.
    callbackServer = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        callbacks.push({
          body: JSON.parse(raw),
          validSignature: verify(
            SECRET,
            req.headers['x-docmind-timestamp'] as string,
            req.headers['x-docmind-signature'] as string,
            raw,
          ).ok,
        });
        res.writeHead(200).end('{}');
      });
    });
    await new Promise<void>((r) => callbackServer.listen(0, '127.0.0.1', r));
    callbackUrl = `http://127.0.0.1:${(callbackServer.address() as AddressInfo).port}/status`;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    await app.get(DatabaseService).query('DELETE FROM document_chunks WHERE document_id = $1', [DOC_ID]);
  });

  afterAll(async () => {
    await app?.get(DatabaseService).query('DELETE FROM document_chunks WHERE document_id = $1', [DOC_ID]);
    await app?.close();
    callbackServer?.close();
  });

  function signedPost(path: string, body: object) {
    const raw = JSON.stringify(body);
    const ts = String(Math.floor(Date.now() / 1000));
    return request(app.getHttpServer())
      .post(path)
      .set('Content-Type', 'application/json')
      .set('X-DocMind-Timestamp', ts)
      .set('X-DocMind-Signature', sign(SECRET, ts, raw))
      .send(raw);
  }

  it('ingests a PDF into pgvector and reports back with a signed callback', async () => {
    await signedPost('/ingest', {
      document_id: DOC_ID,
      storage_path: 'northwind-handbook.pdf',
      mime_type: 'application/pdf',
      callback_url: callbackUrl,
    }).expect(202);

    await vi.waitFor(() => expect(callbacks).toHaveLength(1), { timeout: 15_000 });
    expect(callbacks[0].validSignature).toBe(true);
    expect(callbacks[0].body.status).toBe('ready');

    const { rows } = await app
      .get(DatabaseService)
      .query<{ n: string; pages: number[] }>(
        'SELECT count(*) AS n, array_agg(DISTINCT page ORDER BY page) AS pages FROM document_chunks WHERE document_id = $1',
        [DOC_ID],
      );
    expect(Number(rows[0].n)).toBe(callbacks[0].body.chunk_count);
    expect(rows[0].pages).toEqual([1, 2, 3, 4, 5]);
  });

  it('streams a cited answer from the right page', async () => {
    const res = await signedPost('/ask', {
      question: 'How many days of paid annual leave do full-time employees get?',
      documents: [{ id: DOC_ID, name: 'Northwind Handbook' }],
      top_k: 4,
    }).expect(200);

    const events = res.text
      .trim()
      .split('\n\n')
      .map((block) => {
        const [, event] = /^event: (.+)$/m.exec(block)!;
        const [, data] = /^data: (.+)$/m.exec(block)!;
        return { event, data: JSON.parse(data) };
      });

    const sources = events.find((e) => e.event === 'sources')!.data as { page: number; document_name: string }[];
    expect(sources[0].page).toBe(2);
    expect(sources[0].document_name).toBe('Northwind Handbook');

    const answer = events
      .filter((e) => e.event === 'token')
      .map((e) => e.data.text)
      .join('');
    expect(answer).toContain('24 days');
    expect(answer).toMatch(/\[\d\]/);

    expect(events.at(-1)).toMatchObject({ event: 'done', data: { provider: 'local' } });
  });

  it('finds exact codes through keyword search', async () => {
    const res = await signedPost('/ask', {
      question: 'Which office is in Lisbon?',
      documents: [{ id: DOC_ID, name: 'Handbook' }],
      top_k: 3,
    }).expect(200);
    expect(res.text).toContain('Lisbon');
  });
});
