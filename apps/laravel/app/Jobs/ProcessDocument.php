<?php

namespace App\Jobs;

use App\Enums\DocumentStatus;
use App\Models\Document;
use App\Services\AiServiceClient;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Hands a freshly uploaded document to the AI service.
 * Retries with backoff if the AI service is down; marks the document failed after the last try.
 */
class ProcessDocument implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var list<int> seconds between attempts */
    public array $backoff = [10, 30, 60];

    public function __construct(public Document $document) {}

    public function handle(AiServiceClient $ai): void
    {
        // The user may have deleted it while it waited in the queue.
        if (! $this->document->exists || $this->document->status->isFinal()) {
            return;
        }

        $ai->ingest($this->document);

        $this->document->update(['status' => DocumentStatus::Processing, 'error' => null]);
    }

    public function failed(?Throwable $e): void
    {
        Log::warning('Document ingestion could not be started', [
            'document_id' => $this->document->id,
            'error' => $e?->getMessage(),
        ]);

        $this->document->update([
            'status' => DocumentStatus::Failed,
            'error' => 'The AI service could not be reached. Please try again later.',
        ]);
    }
}
