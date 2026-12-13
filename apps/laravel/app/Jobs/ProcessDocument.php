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
 * Hands an uploaded document to the AI service.
 * Retries with backoff if the AI service is down; marks the document failed after the last try.
 */
class ProcessDocument implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** If the user deleted the document before the job ran, just drop the job. */
    public bool $deleteWhenMissingModels = true;

    /** @var list<int> seconds between attempts */
    public array $backoff = [10, 30, 60];

    public function __construct(public Document $document) {}

    public function handle(AiServiceClient $ai): void
    {
        // The user may have deleted it, or it may have finished, while it waited in the queue.
        $this->document->refresh();
        if ($this->document->status->isFinal()) {
            return;
        }

        $ai->ingest($this->document);

        $this->document->status = DocumentStatus::Processing;
        $this->document->error = null;
        // touch() so documents:retry-stale measures time since the last hand-off.
        $this->document->touch();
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
