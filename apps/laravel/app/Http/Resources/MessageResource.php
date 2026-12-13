<?php

namespace App\Http\Resources;

use App\Models\Message;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin Message
 */
class MessageResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'role' => $this->role,
            'content' => $this->content,
            'citations' => $this->citations ?? [],
            'usage' => $this->role === 'assistant' ? [
                'provider' => $this->provider,
                'model' => $this->model,
                'input_tokens' => $this->input_tokens,
                'output_tokens' => $this->output_tokens,
                'cost_usd' => $this->cost_usd,
                'latency_ms' => $this->latency_ms,
            ] : null,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
