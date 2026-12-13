<?php

namespace App\Providers;

use App\Services\AiServiceClient;
use App\Services\Signer;
use Illuminate\Http\Client\Factory as HttpFactory;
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
        ));
    }

    public function boot(): void
    {
        //
    }
}
