<?php

namespace Tests\Feature;

use App\Models\Conversation;
use App\Models\Document;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ConversationTest extends TestCase
{
    use RefreshDatabase;

    public function test_user_can_start_a_conversation_over_their_documents(): void
    {
        $user = User::factory()->create();
        $docs = Document::factory()->count(2)->for($user)->create();
        Sanctum::actingAs($user);

        $response = $this->postJson('/api/conversations', ['document_ids' => $docs->pluck('id')->all()]);

        $response->assertCreated()
            ->assertJsonCount(2, 'data.documents')
            ->assertJsonPath('data.messages', []);
        $this->assertDatabaseCount('conversation_document', 2);
    }

    public function test_cannot_attach_someone_elses_document(): void
    {
        $user = User::factory()->create();
        $foreign = Document::factory()->create();
        Sanctum::actingAs($user);

        $this->postJson('/api/conversations', ['document_ids' => [$foreign->id]])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('document_ids.0');
    }

    public function test_conversations_are_private(): void
    {
        $mine = Conversation::factory()->create();
        $theirs = Conversation::factory()->create();
        Sanctum::actingAs($mine->user);

        $this->getJson('/api/conversations')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson("/api/conversations/{$theirs->id}")->assertNotFound();
        $this->deleteJson("/api/conversations/{$theirs->id}")->assertNotFound();
        $this->postJson("/api/conversations/{$theirs->id}/messages", ['content' => 'hi'])->assertNotFound();

        $this->deleteJson("/api/conversations/{$mine->id}")->assertNoContent();
        $this->assertModelMissing($mine);
    }
}
