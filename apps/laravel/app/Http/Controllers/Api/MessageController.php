<?php

namespace App\Http\Controllers\Api;

use App\Enums\DocumentStatus;
use App\Http\Controllers\Controller;
use App\Models\Conversation;
use App\Models\Message;
use App\Services\AiServiceClient;
use App\Services\UsageService;
use App\Support\SseParser;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

/**
 * Asks a question in a conversation and streams the answer back.
 *
 * Laravel stays in the middle (instead of the browser calling the AI service)
 * so it can enforce auth, ownership and quotas, and save the answer, its
 * citations and its cost when the stream ends.
 */
class MessageController extends Controller
{
    public function __construct(
        private readonly AiServiceClient $ai,
        private readonly UsageService $usage,
    ) {}

    public function store(Request $request, Conversation $conversation): StreamedResponse|\Illuminate\Http\JsonResponse
    {
        abort_unless($conversation->user_id === $request->user()->id, 404);

        $data = $request->validate([
            'content' => ['required', 'string', 'max:2000'],
        ]);

        if ($this->usage->hasReachedDailyLimit($request->user())) {
            return response()->json([
                'message' => "You've reached today's limit of {$this->usage->dailyLimit()} questions. It resets at midnight.",
            ], 429);
        }

        $documents = $conversation->documents()
            ->where('status', DocumentStatus::Ready)
            ->get(['documents.id', 'original_name']);

        if ($documents->isEmpty()) {
            return response()->json([
                'message' => "None of this conversation's documents are ready yet. Try again once processing finishes.",
            ], 422);
        }

        // History is taken before saving the new question.
        $history = $conversation->messages()
            ->reorder('id', 'desc')
            ->limit(6)
            ->get(['role', 'content'])
            ->reverse()
            ->values()
            ->map(fn (Message $m) => ['role' => $m->role, 'content' => $m->content])
            ->all();

        $question = $conversation->messages()->create(['role' => 'user', 'content' => trim($data['content'])]);
        $conversation->title ??= Str::limit($question->content, 60);
        $conversation->touch();
        $conversation->save();

        $payload = [
            'question' => $question->content,
            'documents' => $documents->map(fn ($d) => ['id' => $d->id, 'name' => $d->original_name])->values()->all(),
            'history' => $history,
        ];

        return response()->stream(
            fn () => $this->relay($conversation, $question, $payload),
            200,
            [
                'Content-Type' => 'text/event-stream; charset=utf-8',
                'Cache-Control' => 'no-cache, no-transform',
                'X-Accel-Buffering' => 'no',
            ],
        );
    }

    /**
     * Forwards events from the AI service to the browser while collecting the
     * answer, then saves it with only the sources it actually cited.
     */
    private function relay(Conversation $conversation, Message $question, array $payload): void
    {
        $answer = '';
        $sources = [];
        $done = null;

        try {
            $stream = $this->ai->ask($payload);
            $parser = new SseParser;

            while (! $stream->eof()) {
                $bytes = $stream->read(2048);
                if ($bytes === '') {
                    continue;
                }

                foreach ($parser->push($bytes) as $event) {
                    match ($event['event']) {
                        'sources' => $sources = $event['data'] ?? [],
                        'token' => $answer .= $event['data']['text'] ?? '',
                        'done' => $done = $event['data'],
                        'error' => throw new \RuntimeException($event['data']['message'] ?? 'AI service error'),
                        default => null,
                    };

                    if (in_array($event['event'], ['sources', 'token'], true)) {
                        $this->emit($event['event'], $event['data']);
                    }
                }

                if (connection_aborted()) {
                    break;
                }
            }
        } catch (Throwable $e) {
            Log::error('Answer stream failed', ['conversation_id' => $conversation->id, 'error' => $e->getMessage()]);
            $this->emit('error', ['message' => 'The answer could not be generated. Please try again.']);

            return;
        }

        if ($answer === '') {
            $this->emit('error', ['message' => 'The answer was interrupted. Please try again.']);

            return;
        }

        // The AI service may add citations after streaming (for models that forget them).
        if (is_string($done['final_answer'] ?? null) && $done['final_answer'] !== '') {
            $answer = $done['final_answer'];
        }

        $inputTokens = (int) ($done['usage']['input_tokens'] ?? 0);
        $outputTokens = (int) ($done['usage']['output_tokens'] ?? 0);

        $reply = $conversation->messages()->create([
            'role' => 'assistant',
            'content' => trim($answer),
            'citations' => $this->citedSources($answer, $sources),
            'provider' => $done['provider'] ?? null,
            'model' => $done['model'] ?? null,
            'input_tokens' => $inputTokens,
            'output_tokens' => $outputTokens,
            'cost_usd' => $this->usage->costFor($inputTokens, $outputTokens),
            'latency_ms' => $done['total_ms'] ?? null,
        ]);

        $this->emit('done', [
            'question_id' => $question->id,
            'message_id' => $reply->id,
            'content' => $reply->content,
            'citations' => $reply->citations,
            'usage' => [
                'provider' => $reply->provider,
                'model' => $reply->model,
                'input_tokens' => $inputTokens,
                'output_tokens' => $outputTokens,
                'cost_usd' => $reply->cost_usd,
                'latency_ms' => $reply->latency_ms,
            ],
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $sources
     * @return list<array<string, mixed>>
     */
    private function citedSources(string $answer, array $sources): array
    {
        preg_match_all('/\[(\d+)\]/', $answer, $m);
        $cited = array_flip(array_map('intval', $m[1]));

        return array_values(array_map(
            fn ($s) => [
                'n' => $s['n'],
                'document_id' => $s['document_id'],
                'document_name' => $s['document_name'],
                'page' => $s['page'],
                'content' => $s['content'],
            ],
            array_filter($sources, fn ($s) => isset($cited[$s['n'] ?? -1])),
        ));
    }

    private function emit(string $event, mixed $data): void
    {
        echo "event: {$event}\ndata: ".json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n\n";

        if (ob_get_level() > 0) {
            ob_flush();
        }
        flush();
    }
}
