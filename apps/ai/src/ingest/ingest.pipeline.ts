import { Inject, Injectable, Logger } from '@nestjs/common';
import { ChunkRepository } from '../chunks/chunk.repository.js';
import { chunkPages } from '../chunking/chunker.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { EMBEDDINGS, type EmbeddingProvider } from '../embeddings/embeddings.js';
import { EmptyDocumentError, extractPages, UnsupportedDocumentError } from '../extraction/extract.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../storage/object-storage.js';
import type { IngestRequest } from './ingest.dto.js';

export interface IngestResult {
  documentId: number;
  pages: number;
  chunks: number;
  tokens: number;
  ms: number;
}

/** Messages shown to the user; internals stay in the logs. */
export function userFacingError(err: unknown): string {
  if (err instanceof EmptyDocumentError || err instanceof UnsupportedDocumentError) return err.message;
  const msg = (err as Error)?.message ?? '';
  if (/password|encrypted/i.test(msg)) return 'Password-protected files are not supported.';
  if (/Invalid PDF|corrupt|end of central directory/i.test(msg)) return 'The file looks damaged and could not be read.';
  return 'Processing failed. Please try uploading the file again.';
}

/**
 * download -> extract text per page -> chunk -> embed (batched) -> store in pgvector
 */
@Injectable()
export class IngestPipeline {
  private readonly logger = new Logger(IngestPipeline.name);
  private static readonly EMBED_BATCH = 64;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(EMBEDDINGS) private readonly embeddings: EmbeddingProvider,
    private readonly chunks: ChunkRepository,
  ) {}

  async run(req: Pick<IngestRequest, 'document_id' | 'storage_path' | 'mime_type'>): Promise<IngestResult> {
    const started = Date.now();

    const file = await this.storage.get(req.storage_path);
    const pages = await extractPages(file, req.mime_type);
    const chunks = chunkPages(pages, this.config.chunking);

    const vectors: number[][] = [];
    for (let i = 0; i < chunks.length; i += IngestPipeline.EMBED_BATCH) {
      const batch = chunks.slice(i, i + IngestPipeline.EMBED_BATCH);
      vectors.push(...(await this.embeddings.embed(batch.map((c) => c.content))));
    }

    await this.chunks.replaceForDocument(req.document_id, chunks, vectors);

    const result: IngestResult = {
      documentId: req.document_id,
      pages: pages.length,
      chunks: chunks.length,
      tokens: chunks.reduce((s, c) => s + c.tokenCount, 0),
      ms: Date.now() - started,
    };
    this.logger.log(
      `Ingested document ${result.documentId}: ${result.pages} pages, ${result.chunks} chunks in ${result.ms}ms`,
    );
    return result;
  }
}
