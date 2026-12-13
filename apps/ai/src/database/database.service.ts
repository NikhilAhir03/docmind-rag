import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';

export type Query = <T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params?: unknown[],
) => Promise<pg.QueryResult<T>>;

/**
 * Thin wrapper around a pg Pool.
 *
 * Laravel owns users/documents/conversations (its own migrations). The AI service
 * owns the vector side: the pgvector extension and the document_chunks table,
 * created here on startup so the service boots against an empty database.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: pg.Pool;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
  }

  async onModuleInit(): Promise<void> {
    if (process.env.DB_SKIP_MIGRATE === 'true') return;
    await this.migrate();
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  query: Query = (text, params) => this.pool.query(text, params);

  async transaction<T>(work: (query: Query) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work((text, params) => client.query(text, params));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async migrate(): Promise<void> {
    const dims = this.config.embeddings.dimensions;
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
    // Keyword side of hybrid search.
    await this.pool.query(`
      ALTER TABLE document_chunks
      ADD COLUMN IF NOT EXISTS content_tsv tsvector
      GENERATED ALWAYS AS (to_tsvector('english', content)) STORED
    `);
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS document_chunks_document_id_idx ON document_chunks (document_id)',
    );
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS document_chunks_content_tsv_idx ON document_chunks USING gin (content_tsv)',
    );
    // HNSW for fast approximate cosine search; pgvector supports it up to 2000 dims.
    if (dims <= 2000) {
      await this.pool.query(`
        CREATE INDEX IF NOT EXISTS document_chunks_embedding_idx
        ON document_chunks USING hnsw (embedding vector_cosine_ops)
      `);
    }

    const { rows } = await this.pool.query<{ dims: number }>(`
      SELECT atttypmod AS dims FROM pg_attribute
      WHERE attrelid = 'document_chunks'::regclass AND attname = 'embedding'
    `);
    if (rows[0] && rows[0].dims !== dims) {
      throw new Error(
        `document_chunks.embedding has ${rows[0].dims} dimensions but EMBEDDING_DIMENSIONS=${dims}. ` +
          'Drop the table (DROP TABLE document_chunks) and re-upload documents after changing embedding models.',
      );
    }
    this.logger.log(`Vector schema ready (embedding dims: ${dims})`);
  }
}
