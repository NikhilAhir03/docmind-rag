import { BadRequestException } from '@nestjs/common';

export const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
] as const;

export interface IngestRequest {
  document_id: number;
  /** Object key in the shared S3/MinIO bucket. */
  storage_path: string;
  mime_type: (typeof SUPPORTED_MIME_TYPES)[number];
  /** Laravel URL to report status back to (used from Week 2). */
  callback_url: string;
}

/** Small hand-rolled validator, so the service has no extra dependencies yet. */
export function parseIngestRequest(body: unknown): IngestRequest {
  const errors: string[] = [];
  const b = (body ?? {}) as Record<string, unknown>;

  if (!Number.isInteger(b.document_id) || (b.document_id as number) < 1) {
    errors.push('document_id must be a positive integer');
  }
  if (typeof b.storage_path !== 'string' || b.storage_path.length === 0) {
    errors.push('storage_path is required');
  }
  if (!SUPPORTED_MIME_TYPES.includes(b.mime_type as IngestRequest['mime_type'])) {
    errors.push(`mime_type must be one of: ${SUPPORTED_MIME_TYPES.join(', ')}`);
  }
  if (typeof b.callback_url !== 'string' || !/^https?:\/\//.test(b.callback_url)) {
    errors.push('callback_url must be an http(s) URL');
  }

  if (errors.length) throw new BadRequestException(errors);
  return b as unknown as IngestRequest;
}
