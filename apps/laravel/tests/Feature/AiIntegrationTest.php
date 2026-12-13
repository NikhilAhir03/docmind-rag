<?php

namespace Tests\Feature;

use App\Enums\DocumentStatus;
use App\Jobs\ProcessDocument;
use App\Models\Document;
use App\Services\Signer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AiIntegrationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'ai.url' => 'http://ai.test',
            'ai.secret' => 'shared-secret',
            'ai.callback_base_url' => 'http://laravel.test',
        ]);
    }

    public function test_job_sends_a_signed_ingest_request_and_marks_processing(): void
    {
        Http::fake(['ai.test/ingest' => Http::response(['status' => 'queued', 'document_id' => 1], 202)]);
        $document = Document::factory()->create();

        ProcessDocument::dispatchSync($document);

        Http::assertSent(function (Request $request) use ($document) {
            $signer = new Signer('shared-secret');

            return $request->url() === 'http://ai.test/ingest'
                && $request['document_id'] === $document->id
                && $request['callback_url'] === "http://laravel.test/api/internal/documents/{$document->id}/status"
                && $signer->verify(
                    $request->header(Signer::TIMESTAMP_HEADER)[0] ?? null,
                    $request->header(Signer::SIGNATURE_HEADER)[0] ?? null,
                    $request->body(),
                );
        });

        $this->assertSame(DocumentStatus::Processing, $document->fresh()->status);
    }

    public function test_job_failure_marks_document_failed(): void
    {
        $document = Document::factory()->create();

        (new ProcessDocument($document))->failed(new \RuntimeException('connection refused'));

        $this->assertSame(DocumentStatus::Failed, $document->fresh()->status);
        $this->assertNotNull($document->fresh()->error);
    }

    public function test_status_callback_rejects_unsigned_requests(): void
    {
        $document = Document::factory()->create();

        $this->postJson("/api/internal/documents/{$document->id}/status", ['status' => 'ready'])
            ->assertUnauthorized();

        $this->assertSame(DocumentStatus::Uploaded, $document->fresh()->status);
    }

    public function test_signed_status_callback_updates_the_document(): void
    {
        $document = Document::factory()->status(DocumentStatus::Processing)->create();
        $body = json_encode(['status' => 'ready', 'chunk_count' => 37]);

        $this->call(
            'POST',
            "/api/internal/documents/{$document->id}/status",
            server: $this->transformHeadersToServerVars(
                (new Signer('shared-secret'))->headersFor($body) + [
                    'Content-Type' => 'application/json',
                    'Accept' => 'application/json',
                ]
            ),
            content: $body,
        )->assertOk()->assertJsonPath('data.status', 'ready');

        $document->refresh();
        $this->assertSame(DocumentStatus::Ready, $document->status);
        $this->assertSame(37, $document->chunk_count);
    }
}
