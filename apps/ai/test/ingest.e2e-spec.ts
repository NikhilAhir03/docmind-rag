import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { sign } from '../src/auth/hmac.js';
import { ChunkRepository } from '../src/chunks/chunk.repository.js';
import { DatabaseService } from '../src/database/database.service.js';
import { CallbackClient } from '../src/ingest/callback.client.js';
import { IngestPipeline } from '../src/ingest/ingest.pipeline.js';

const SECRET = 'e2e-secret';

/** HTTP-level tests with the database and pipeline mocked out. */
describe('AI service HTTP API (e2e, no database)', () => {
  let app: INestApplication;
  const pipelineRun = vi.fn().mockResolvedValue({ documentId: 42, pages: 1, chunks: 3, tokens: 90, ms: 5 });
  const callbackSend = vi.fn().mockResolvedValue(true);
  const deleteForDocument = vi.fn().mockResolvedValue(7);

  beforeAll(async () => {
    process.env.AI_SERVICE_SECRET = SECRET;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue({ ping: async () => true, onModuleInit: async () => {}, onModuleDestroy: async () => {} })
      .overrideProvider(IngestPipeline)
      .useValue({ run: pipelineRun })
      .overrideProvider(CallbackClient)
      .useValue({ send: callbackSend })
      .overrideProvider(ChunkRepository)
      .useValue({ deleteForDocument, hybridSearch: vi.fn().mockResolvedValue([]) })
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const payload = {
    document_id: 42,
    storage_path: 'documents/1/abc.pdf',
    mime_type: 'application/pdf',
    callback_url: 'http://laravel:8000/api/internal/documents/42/status',
  };

  function signed(method: 'post' | 'delete', path: string, body?: object) {
    const raw = body ? JSON.stringify(body) : '';
    const ts = String(Math.floor(Date.now() / 1000));
    const req = request(app.getHttpServer())
      [method](path)
      .set('X-DocMind-Timestamp', ts)
      .set('X-DocMind-Signature', sign(SECRET, ts, raw));
    return body ? req.set('Content-Type', 'application/json').send(raw) : req;
  }

  it('rejects unsigned and badly signed requests with 401', async () => {
    await request(app.getHttpServer()).post('/ingest').send(payload).expect(401);
    await request(app.getHttpServer())
      .post('/ingest')
      .set('X-DocMind-Timestamp', String(Math.floor(Date.now() / 1000)))
      .set('X-DocMind-Signature', 'sha256=deadbeef')
      .send(payload)
      .expect(401);
  });

  it('accepts a signed ingest, processes it in the background and calls back', async () => {
    const res = await signed('post', '/ingest', payload).expect(202);
    expect(res.body).toEqual({ status: 'queued', document_id: 42 });

    await vi.waitFor(() => expect(callbackSend).toHaveBeenCalled());
    expect(pipelineRun).toHaveBeenCalledWith(expect.objectContaining({ document_id: 42 }));
    expect(callbackSend).toHaveBeenCalledWith(payload.callback_url, { status: 'ready', chunk_count: 3 });
  });

  it('reports a failed ingest with a user-friendly message', async () => {
    pipelineRun.mockRejectedValueOnce(new Error('Invalid PDF structure'));
    callbackSend.mockClear();

    await signed('post', '/ingest', { ...payload, document_id: 43 }).expect(202);

    await vi.waitFor(() => expect(callbackSend).toHaveBeenCalled());
    expect(callbackSend).toHaveBeenCalledWith(payload.callback_url, {
      status: 'failed',
      error: 'The file looks damaged and could not be read.',
    });
  });

  it('returns 400 for a signed but invalid payload', async () => {
    const res = await signed('post', '/ingest', { ...payload, mime_type: 'image/png' }).expect(400);
    expect(JSON.stringify(res.body)).toContain('mime_type');
  });

  it('deletes a document’s chunks', async () => {
    const res = await signed('delete', '/documents/42/chunks').expect(200);
    expect(res.body).toEqual({ document_id: 42, deleted: 7 });
    expect(deleteForDocument).toHaveBeenCalledWith(42);
  });

  it('answers "not found" without calling a model when nothing is retrieved', async () => {
    const res = await signed('post', '/ask', {
      question: 'Anything?',
      documents: [{ id: 1, name: 'Doc' }],
    }).expect(200);

    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.text).toContain('event: sources\ndata: []');
    expect(res.text).toContain("I couldn't find that in your documents.");
    expect(res.text).toContain('event: done');
  });

  it('validates /ask input before streaming', async () => {
    await signed('post', '/ask', { question: '', documents: [] }).expect(400);
  });

  it('GET /health reports database and provider info', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      database: true,
      embeddings: { provider: 'local' },
      llm: { provider: 'local' },
    });
  });
});
