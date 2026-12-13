import { Injectable, Logger } from '@nestjs/common';
import type { IngestRequest } from './ingest.dto.js';

export interface IngestAccepted {
  status: 'queued';
  document_id: number;
}

/**
 * Week 1: accepts the job and logs it.
 *
 * Week 2 replaces the body of `accept` with the real pipeline:
 *   download from S3 -> extract text (PDF/DOCX) -> chunk -> embed ->
 *   insert into document_chunks -> POST signed status to callback_url.
 */
@Injectable()
export class IngestService {
  private readonly logger = new Logger(IngestService.name);

  accept(req: IngestRequest): IngestAccepted {
    this.logger.log(
      `Queued document ${req.document_id} (${req.mime_type}) from ${req.storage_path}`,
    );
    return { status: 'queued', document_id: req.document_id };
  }
}
