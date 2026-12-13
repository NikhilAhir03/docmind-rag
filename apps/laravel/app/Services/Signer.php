<?php

namespace App\Services;

/**
 * HMAC request signing shared with the NestJS AI service (apps/ai/src/auth/hmac.ts).
 *
 *   X-DocMind-Timestamp: <unix seconds>
 *   X-DocMind-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>
 */
class Signer
{
    public const TIMESTAMP_HEADER = 'X-DocMind-Timestamp';

    public const SIGNATURE_HEADER = 'X-DocMind-Signature';

    public const MAX_SKEW_SECONDS = 300;

    public function __construct(private readonly string $secret) {}

    public function sign(string $timestamp, string $body): string
    {
        return 'sha256='.hash_hmac('sha256', $timestamp.'.'.$body, $this->secret);
    }

    /**
     * @return array<string, string> headers to attach to an outgoing request
     */
    public function headersFor(string $body, ?int $now = null): array
    {
        $timestamp = (string) ($now ?? time());

        return [
            self::TIMESTAMP_HEADER => $timestamp,
            self::SIGNATURE_HEADER => $this->sign($timestamp, $body),
        ];
    }

    public function verify(?string $timestamp, ?string $signature, string $body, ?int $now = null): bool
    {
        if ($this->secret === '' || $timestamp === null || $signature === null) {
            return false;
        }

        if (! ctype_digit($timestamp)) {
            return false;
        }

        if (abs(($now ?? time()) - (int) $timestamp) > self::MAX_SKEW_SECONDS) {
            return false;
        }

        return hash_equals($this->sign($timestamp, $body), $signature);
    }
}
