<?php

namespace App\Services;

use App\Models\Message;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;

/**
 * Tracks questions, tokens and cost per user, and enforces the daily quota.
 */
class UsageService
{
    public function questionsToday(User $user): int
    {
        return $this->userMessages($user)
            ->where('role', 'user')
            ->where('created_at', '>=', now()->startOfDay())
            ->count();
    }

    public function dailyLimit(): int
    {
        return (int) config('ai.limits.questions_per_day');
    }

    public function hasReachedDailyLimit(User $user): bool
    {
        $limit = $this->dailyLimit();

        return $limit > 0 && $this->questionsToday($user) >= $limit;
    }

    public function costFor(int $inputTokens, int $outputTokens): float
    {
        return round(
            $inputTokens / 1_000_000 * (float) config('ai.pricing.input_per_million')
            + $outputTokens / 1_000_000 * (float) config('ai.pricing.output_per_million'),
            6,
        );
    }

    /**
     * @return array<string, mixed>
     */
    public function summary(User $user): array
    {
        $month = $this->userMessages($user)
            ->where('created_at', '>=', now()->startOfMonth())
            ->selectRaw("
                SUM(CASE WHEN role = 'user' THEN 1 ELSE 0 END) AS questions,
                COALESCE(SUM(input_tokens), 0) AS input_tokens,
                COALESCE(SUM(output_tokens), 0) AS output_tokens,
                COALESCE(SUM(cost_usd), 0) AS cost_usd
            ")
            ->first();

        return [
            'today' => [
                'questions' => $this->questionsToday($user),
                'limit' => $this->dailyLimit() ?: null,
            ],
            'this_month' => [
                'questions' => (int) ($month->questions ?? 0),
                'input_tokens' => (int) $month->input_tokens,
                'output_tokens' => (int) $month->output_tokens,
                'cost_usd' => round((float) $month->cost_usd, 4),
            ],
            'documents' => [
                'count' => $user->documents()->count(),
                'limit' => (int) config('ai.limits.max_documents') ?: null,
            ],
        ];
    }

    /**
     * @return Builder<Message>
     */
    private function userMessages(User $user): Builder
    {
        return Message::query()->whereHas('conversation', fn (Builder $q) => $q->where('user_id', $user->id));
    }
}
