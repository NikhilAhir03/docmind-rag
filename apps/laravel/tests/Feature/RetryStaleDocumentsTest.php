<?php

namespace Tests\Feature;

use App\Enums\DocumentStatus;
use App\Jobs\ProcessDocument;
use App\Models\Document;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class RetryStaleDocumentsTest extends TestCase
{
    use RefreshDatabase;

    public function test_resends_stuck_documents_and_gives_up_on_very_old_ones(): void
    {
        Queue::fake();

        $stuck = Document::factory()->status(DocumentStatus::Processing)->create();
        $stuck->forceFill(['updated_at' => now()->subMinutes(20)])->saveQuietly();

        $fresh = Document::factory()->status(DocumentStatus::Processing)->create();

        $ancient = Document::factory()->status(DocumentStatus::Uploaded)->create();
        $ancient->forceFill(['created_at' => now()->subHours(5), 'updated_at' => now()->subHours(5)])->saveQuietly();

        $done = Document::factory()->status(DocumentStatus::Ready)->create();
        $done->forceFill(['updated_at' => now()->subDay()])->saveQuietly();

        $this->artisan('documents:retry-stale')
            ->expectsOutput('Re-sent 1 document(s); marked 1 as failed.')
            ->assertSuccessful();

        Queue::assertPushed(ProcessDocument::class, 1);
        Queue::assertPushed(ProcessDocument::class, fn ($job) => $job->document->is($stuck));
        $this->assertSame(DocumentStatus::Failed, $ancient->fresh()->status);
        $this->assertSame(DocumentStatus::Processing, $fresh->fresh()->status);
    }
}
