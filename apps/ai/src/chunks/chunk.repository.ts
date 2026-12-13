import { Injectable } from '@nestjs/common';
import type { Chunk } from '../chunking/chunker.js';
import { DatabaseService } from '../database/database.service.js';
import { toPgVector } from '../embeddings/embeddings.js';

export interface RetrievedChunk {
  id: number;
  documentId: number;
  page: number | null;
  chunkIndex: number;
  content: string;
  score: number;
}

/** Reciprocal Rank Fusion constant: dampens the advantage of the very top ranks. */
const RRF_K = 60;

@Injectable()
export class ChunkRepository {
  constructor(private readonly db: DatabaseService) {}

  /** Atomically replaces all chunks of a document (re-ingesting is idempotent). */
  async replaceForDocument(documentId: number, chunks: Chunk[], embeddings: number[][]): Promise<void> {
    await this.db.transaction(async (q) => {
      await q('DELETE FROM document_chunks WHERE document_id = $1', [documentId]);
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        await q(
          `INSERT INTO document_chunks (document_id, chunk_index, page, content, token_count, embedding)
           VALUES ($1, $2, $3, $4, $5, $6::vector)`,
          [documentId, c.index, c.page, c.content, c.tokenCount, toPgVector(embeddings[i])],
        );
      }
    });
  }

  async deleteForDocument(documentId: number): Promise<number> {
    const res = await this.db.query('DELETE FROM document_chunks WHERE document_id = $1', [documentId]);
    return res.rowCount ?? 0;
  }

  /**
   * Hybrid retrieval: semantic (pgvector cosine distance) + keyword (Postgres
   * full-text search), merged with Reciprocal Rank Fusion. Keyword search
   * rescues exact terms like product codes that embeddings blur together.
   */
  async hybridSearch(
    documentIds: number[],
    queryEmbedding: number[],
    queryText: string,
    limit: number,
  ): Promise<RetrievedChunk[]> {
    if (documentIds.length === 0) return [];
    const candidates = Math.max(limit * 4, 20);

    const { rows } = await this.db.query<{
      id: string;
      document_id: string;
      page: number | null;
      chunk_index: number;
      content: string;
      score: number;
    }>(
      `
      WITH query AS (
        SELECT NULLIF(replace(plainto_tsquery('english', $4)::text, ' & ', ' | '), '')::tsquery AS q
      ),
      vec AS (
        SELECT id, row_number() OVER (ORDER BY embedding <=> $1::vector, id) AS rank
        FROM document_chunks
        WHERE document_id = ANY($2::bigint[]) AND embedding IS NOT NULL
        ORDER BY embedding <=> $1::vector
        LIMIT $3
      ),
      fts AS (
        SELECT c.id, row_number() OVER (ORDER BY ts_rank_cd(c.content_tsv, query.q) DESC, c.id) AS rank
        FROM document_chunks c, query
        WHERE c.document_id = ANY($2::bigint[]) AND query.q IS NOT NULL AND c.content_tsv @@ query.q
        ORDER BY ts_rank_cd(c.content_tsv, query.q) DESC, c.id
        LIMIT $3
      )
      SELECT c.id, c.document_id, c.page, c.chunk_index, c.content,
             COALESCE(1.0 / (${RRF_K} + vec.rank), 0) + COALESCE(1.0 / (${RRF_K} + fts.rank), 0) AS score
      FROM document_chunks c
      LEFT JOIN vec ON vec.id = c.id
      LEFT JOIN fts ON fts.id = c.id
      WHERE vec.id IS NOT NULL OR fts.id IS NOT NULL
      ORDER BY score DESC, c.document_id, c.chunk_index
      LIMIT $5
      `,
      [toPgVector(queryEmbedding), documentIds, candidates, queryText, limit],
    );

    return rows.map((r) => ({
      id: Number(r.id),
      documentId: Number(r.document_id),
      page: r.page,
      chunkIndex: r.chunk_index,
      content: r.content,
      score: Number(r.score),
    }));
  }
}
