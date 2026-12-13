<?php

namespace App\Http\Middleware;

use App\Services\Signer;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Only lets through requests signed by the AI service with AI_SERVICE_SECRET.
 */
class VerifyAiSignature
{
    public function __construct(private readonly Signer $signer) {}

    public function handle(Request $request, Closure $next): Response
    {
        $valid = $this->signer->verify(
            $request->header(Signer::TIMESTAMP_HEADER),
            $request->header(Signer::SIGNATURE_HEADER),
            $request->getContent(),
        );

        abort_unless($valid, 401, 'Invalid request signature.');

        return $next($request);
    }
}
