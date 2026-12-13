<?php

namespace App\Providers;

use App\Services\AiServiceClient;
use App\Services\Signer;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->bind(Signer::class, fn () => new Signer((string) config('ai.secret')));

        $this->app->bind(AiServiceClient::class, fn ($app) => new AiServiceClient(
            http: $app->make(HttpFactory::class),
            signer: $app->make(Signer::class),
            baseUrl: (string) config('ai.url'),
            callbackBaseUrl: (string) config('ai.callback_base_url'),
            timeout: (int) config('ai.timeout'),
            askTimeout: (int) config('ai.ask_timeout'),
        ));
    }

    public function boot(): void
    {
        RateLimiter::for('ask', fn (Request $request) => Limit::perMinute(config('ai.limits.questions_per_minute'))
            ->by((string) $request->user()?->id ?: $request->ip())
            ->response(fn () => response()->json([
                'message' => 'You are asking questions too quickly. Please wait a minute.',
            ], 429)));
    }
}
