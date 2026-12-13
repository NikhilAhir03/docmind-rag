<?php

namespace Tests\Feature;

use App\Enums\DocumentStatus;
use App\Jobs\ProcessDocument;
use App\Models\Document;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class DocumentTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['filesystems.default' => 's3']);
        Storage::fake('s3');
        Queue::fake();
    }

    public function test_user_can_upload_a_pdf_and_it_is_queued_for_processing(): void
    {
        $user = User::factory()->create();
        Sanctum::actingAs($user);

        $response = $this->postJson('/api/documents', [
            'file' => UploadedFile::fake()->create('handbook.pdf', 200, 'application/pdf'),
        ]);

        $response->assertCreated()
            ->assertJsonPath('data.name', 'handbook.pdf')
            ->assertJsonPath('data.status', 'uploaded')
            ->assertJsonPath('data.mime_type', 'application/pdf');

        $document = Document::firstOrFail();
        Storage::disk('s3')->assertExists($document->storage_path);
        Queue::assertPushed(ProcessDocument::class, fn ($job) => $job->document->is($document));
    }

    public function test_unsupported_files_are_rejected(): void
    {
        Sanctum::actingAs(User::factory()->create());

        $this->postJson('/api/documents', [
            'file' => UploadedFile::fake()->create('virus.exe', 10, 'application/octet-stream'),
        ])->assertUnprocessable()->assertJsonValidationErrors('file');

        Queue::assertNothingPushed();
    }

    public function test_users_only_see_their_own_documents(): void
    {
        $mine = Document::factory()->create();
        $theirs = Document::factory()->create();
        Sanctum::actingAs($mine->user);

        $this->getJson('/api/documents')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $mine->id);

        $this->getJson("/api/documents/{$theirs->id}")->assertNotFound();
        $this->deleteJson("/api/documents/{$theirs->id}")->assertNotFound();
    }

    public function test_deleting_a_document_removes_the_file(): void
    {
        $document = Document::factory()->create(['storage_disk' => 's3']);
        Storage::disk('s3')->put($document->storage_path, 'pdf bytes');
        Sanctum::actingAs($document->user);

        $this->deleteJson("/api/documents/{$document->id}")->assertNoContent();

        Storage::disk('s3')->assertMissing($document->storage_path);
        $this->assertModelMissing($document);
    }

    public function test_documents_require_authentication(): void
    {
        $this->getJson('/api/documents')->assertUnauthorized();
        $this->assertSame(DocumentStatus::Uploaded, Document::factory()->make()->status);
    }
}
