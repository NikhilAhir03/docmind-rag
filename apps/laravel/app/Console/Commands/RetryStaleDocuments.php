<?php

namespace App\Console\Commands;

use App\Enums\DocumentStatus;
use App\Jobs\ProcessDocument;
use App\Models\Document;
use Illuminate\Console\Command;

/**
 * Safety net for the AI service's in-memory queue: re-sends documents that got
 * stuck (e.g. the AI service restarted mid-way) and gives up on very old ones.
 */
class RetryStaleDocuments extends Command
{
    protected $signature = 'documents:retry-stale
        {--minutes=15 : Re-send documents stuck in processing for this long}
        {--give-up-hours=3 : Mark documents failed after this many hours}';

    protected $description = 'Re-send documents that are stuck in uploaded/processing';

    public function handle(): int
    {
        $minutes = (int) $this->option('minutes');
        $giveUp = now()->subHours((int) $this->option('give-up-hours'));

        $expired = Document::query()
            ->whereIn('status', [DocumentStatus::Uploaded, DocumentStatus::Processing])
            ->where('created_at', '<', $giveUp)
            ->update([
                'status' => DocumentStatus::Failed,
                'error' => 'Processing took too long. Please upload the file again.',
                'updated_at' => now(),
            ]);

        $retried = 0;
        Document::query()
            ->where(fn ($q) => $q
                ->where(fn ($q) => $q->where('status', DocumentStatus::Uploaded)->where('updated_at', '<', now()->subMinutes(5)))
                ->orWhere(fn ($q) => $q->where('status', DocumentStatus::Processing)->where('updated_at', '<', now()->subMinutes($minutes))))
            ->each(function (Document $document) use (&$retried) {
                ProcessDocument::dispatch($document);
                $retried++;
            });

        $this->info("Re-sent {$retried} document(s); marked {$expired} as failed.");

        return self::SUCCESS;
    }
}
