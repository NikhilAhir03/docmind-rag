<?php

namespace App\Enums;

enum DocumentStatus: string
{
    /** Stored in S3, waiting for the queue worker. */
    case Uploaded = 'uploaded';

    /** Handed to the AI service, being chunked and embedded. */
    case Processing = 'processing';

    /** Chunks and embeddings are in pgvector; ready for questions. */
    case Ready = 'ready';

    case Failed = 'failed';

    public function isFinal(): bool
    {
        return $this === self::Ready || $this === self::Failed;
    }
}
