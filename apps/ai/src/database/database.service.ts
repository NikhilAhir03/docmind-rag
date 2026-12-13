import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pg from 'pg';

/**
 * Thin wrapper around a pg Pool.
 *
 * Laravel owns users/documents (its own migrations). The AI service owns the
 * vector side: the pgvector extension and the document_chunks table, created
 * here on startup so the service can boot against an empty database.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: pg.Pool;

  constructor(private readonly config: ConfigService) {
    this.pool = new pg.Pool({
      connectionString: this.config.get<string>('DATABASE_URL'),
      max: 10,
    });
  }

  async onModuleInit(): Promise<void> {
    if (this.config.get('DB_SKIP_MIGRATE') === 'true') return;
    await this.migrate();
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  query<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params?: unknown[]) {
    return this.pool.query<T>(text, params);
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  private async migrate(): Promise<void> {
    const dims = Number(this.config.get('EMBEDDING_DIMENSIONS', 1536));
    await this.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS document_chunks (
        id           BIGSERIAL PRIMARY KEY,
        document_id  BIGINT      NOT NULL,
        chunk_index  INTEGER     NOT NULL,
        page         INTEGER,
        content      TEXT        NOT NULL,
        token_count  INTEGER,
        embedding    vector(${dims}),
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (document_id, chunk_index)
      )
    `);
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS document_chunks_document_id_idx ON document_chunks (document_id)',
    );
    // HNSW index for fast cosine-similarity search (used from Week 3).
    await this.pool.query(`
      CREATE INDEX IF NOT EXISTS document_chunks_embedding_idx
      ON document_chunks USING hnsw (embedding vector_cosine_ops)
    `);
    this.logger.log(`Vector schema ready (embedding dims: ${dims})`);
  }
}
