import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { sign } from '../src/auth/hmac.js';
import { DatabaseService } from '../src/database/database.service.js';

const SECRET = 'e2e-secret';

describe('POST /ingest (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.AI_SERVICE_SECRET = SECRET;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue({ ping: async () => true, onModuleInit: async () => {}, onModuleDestroy: async () => {} })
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

  function signed(body: object) {
    const raw = JSON.stringify(body);
    const ts = String(Math.floor(Date.now() / 1000));
    return request(app.getHttpServer())
      .post('/ingest')
      .set('Content-Type', 'application/json')
      .set('X-DocMind-Timestamp', ts)
      .set('X-DocMind-Signature', sign(SECRET, ts, raw))
      .send(raw);
  }

  it('rejects unsigned requests with 401', async () => {
    await request(app.getHttpServer()).post('/ingest').send(payload).expect(401);
  });

  it('rejects a bad signature with 401', async () => {
    await request(app.getHttpServer())
      .post('/ingest')
      .set('X-DocMind-Timestamp', String(Math.floor(Date.now() / 1000)))
      .set('X-DocMind-Signature', 'sha256=deadbeef')
      .send(payload)
      .expect(401);
  });

  it('accepts a signed, valid request with 202', async () => {
    const res = await signed(payload).expect(202);
    expect(res.body).toEqual({ status: 'queued', document_id: 42 });
  });

  it('returns 400 for a signed but invalid payload', async () => {
    const res = await signed({ ...payload, mime_type: 'image/png' }).expect(400);
    expect(JSON.stringify(res.body)).toContain('mime_type');
  });

  it('GET /health reports database status', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200, { status: 'ok', database: true });
  });
});
