<?php

namespace Tests\Feature;

use App\Enums\DocumentStatus;
use App\Models\Conversation;
use App\Models\Document;
use App\Models\Message;
use App\Models\User;
use App\Services\Signer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AskTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Conversation $conversation;

    private Document $ready;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'ai.url' => 'http://ai.test',
            'ai.secret' => 'shared-secret',
            'ai.pricing.input_per_million' => 1.0,
            'ai.pricing.output_per_million' => 4.0,
            'ai.limits.questions_per_day' => 100,
        ]);
        Http::preventStrayRequests();

        $this->user = User::factory()->create();
        $this->ready = Document::factory()->for($this->user)
            ->status(DocumentStatus::Ready)->create(['original_name' => 'Handbook.pdf']);
        $pending = Document::factory()->for($this->user)->status(DocumentStatus::Processing)->create();

        $this->conversation = Conversation::factory()->for($this->user)->create();
        $this->conversation->documents()->attach([$this->ready->id, $pending->id]);

        Sanctum::actingAs($this->user);
    }

    private function fakeAiStream(string $answer = 'You get 24 days of leave [1].', ?string $finalAnswer = null): void
    {
        $sources = [
            ['n' => 1, 'chunk_id' => 10, 'document_id' => $this->ready->id, 'document_name' => 'Handbook.pdf', 'page' => 2, 'content' => '24 days of paid annual leave', 'score' => 0.03],
            ['n' => 2, 'chunk_id' => 11, 'document_id' => $this->ready->id, 'document_name' => 'Handbook.pdf', 'page' => 3, 'content' => 'Meal allowance', 'score' => 0.01],
        ];
        $body = 'event: sources'."\n".'data: '.json_encode($sources)."\n\n";
        foreach (explode(' ', $answer) as $i => $word) {
            $body .= "event: token\ndata: ".json_encode(['text' => ($i ? ' ' : '').$word])."\n\n";
        }
        $body .= "event: done\ndata: ".json_encode([
            'provider' => 'openai', 'model' => 'test-model',
            'usage' => ['input_tokens' => 1000, 'output_tokens' => 250],
            'retrieval_ms' => 12, 'total_ms' => 340,
        ] + ($finalAnswer ? ['final_answer' => $finalAnswer] : []))."\n\n";

        Http::fake(['ai.test/ask' => Http::response($body, 200, ['Content-Type' => 'text/event-stream'])]);
    }

    public function test_streams_the_answer_and_saves_it_with_citations_and_cost(): void
    {
        $this->fakeAiStream();

        $response = $this->post("/api/conversations/{$this->conversation->id}/messages", [
            'content' => 'How much annual leave do I get?',
        ], ['Accept' => 'text/event-stream']);

        $response->assertOk();
        $this->assertStringContainsString('text/event-stream', $response->headers->get('Content-Type'));

        $stream = $response->streamedContent();
        $this->assertStringContainsString("event: sources\n", $stream);
        $this->assertStringContainsString('event: token', $stream);
        $this->assertStringContainsString('event: done', $stream);

        // Only ready documents are sent, the request is signed, and history is empty.
        Http::assertSent(function (Request $request) {
            $signer = new Signer('shared-secret');

            return $request->url() === 'http://ai.test/ask'
                && $request['question'] === 'How much annual leave do I get?'
                && $request['documents'] === [['id' => $this->ready->id, 'name' => 'Handbook.pdf']]
                && $request['history'] === []
                && $signer->verify(
                    $request->header(Signer::TIMESTAMP_HEADER)[0] ?? null,
                    $request->header(Signer::SIGNATURE_HEADER)[0] ?? null,
                    $request->body(),
                );
        });

        $reply = Message::where('role', 'assistant')->firstOrFail();
        $this->assertSame('You get 24 days of leave [1].', $reply->content);
        $this->assertCount(1, $reply->citations, 'only cited sources are stored');
        $this->assertSame(2, $reply->citations[0]['page']);
        $this->assertSame(1000, $reply->input_tokens);
        $this->assertSame(250, $reply->output_tokens);
        $this->assertEqualsWithDelta(0.002, $reply->cost_usd, 0.000001); // 1000*1/1M + 250*4/1M
        $this->assertSame('How much annual leave do I get?', $this->conversation->fresh()->title);
    }

    public function test_saves_the_answer_with_citations_added_by_the_ai_service(): void
    {
        $this->fakeAiStream('You get 24 days of leave.', 'You get 24 days of leave [1].');

        $stream = $this->post("/api/conversations/{$this->conversation->id}/messages", ['content' => 'Leave?'])
            ->streamedContent();

        $reply = Message::where('role', 'assistant')->firstOrFail();
        $this->assertSame('You get 24 days of leave [1].', $reply->content);
        $this->assertCount(1, $reply->citations);
        $this->assertStringContainsString('"content":"You get 24 days of leave [1]."', $stream);
    }

    public function test_sends_previous_turns_as_history(): void
    {
        $this->conversation->messages()->createMany([
            ['role' => 'user', 'content' => 'First question?'],
            ['role' => 'assistant', 'content' => 'First answer [1].'],
        ]);
        $this->fakeAiStream();

        $this->post("/api/conversations/{$this->conversation->id}/messages", ['content' => 'And then?'])
            ->streamedContent();

        Http::assertSent(fn (Request $r) => $r['history'] === [
            ['role' => 'user', 'content' => 'First question?'],
            ['role' => 'assistant', 'content' => 'First answer [1].'],
        ]);
    }

    public function test_reports_an_error_event_when_the_ai_service_fails(): void
    {
        Http::fake(['ai.test/ask' => Http::response('boom', 500)]);

        $stream = $this->post("/api/conversations/{$this->conversation->id}/messages", ['content' => 'Q?'])
            ->assertOk()
            ->streamedContent();

        $this->assertStringContainsString('event: error', $stream);
        $this->assertSame(0, Message::where('role', 'assistant')->count());
    }

    public function test_refuses_when_no_document_is_ready(): void
    {
        $this->ready->update(['status' => DocumentStatus::Processing]);

        $this->postJson("/api/conversations/{$this->conversation->id}/messages", ['content' => 'Q?'])
            ->assertUnprocessable();
        Http::assertNothingSent();
    }

    public function test_enforces_the_daily_question_limit(): void
    {
        config(['ai.limits.questions_per_day' => 2]);
        $this->conversation->messages()->createMany([
            ['role' => 'user', 'content' => 'one'],
            ['role' => 'user', 'content' => 'two'],
        ]);

        $this->postJson("/api/conversations/{$this->conversation->id}/messages", ['content' => 'three'])
            ->assertStatus(429)
            ->assertJsonPath('message', "You've reached today's limit of 2 questions. It resets at midnight.");
        Http::assertNothingSent();
    }

    public function test_usage_endpoint_summarizes_questions_tokens_and_cost(): void
    {
        $this->conversation->messages()->createMany([
            ['role' => 'user', 'content' => 'q'],
            ['role' => 'assistant', 'content' => 'a', 'input_tokens' => 1200, 'output_tokens' => 300, 'cost_usd' => 0.0024],
        ]);

        $this->getJson('/api/usage')
            ->assertOk()
            ->assertJsonPath('data.today.questions', 1)
            ->assertJsonPath('data.today.limit', 100)
            ->assertJsonPath('data.this_month.input_tokens', 1200)
            ->assertJsonPath('data.this_month.output_tokens', 300)
            ->assertJsonPath('data.this_month.cost_usd', 0.0024)
            ->assertJsonPath('data.documents.count', 2);
    }
}
