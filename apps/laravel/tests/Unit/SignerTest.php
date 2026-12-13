<?php

namespace Tests\Unit;

use App\Services\Signer;
use PHPUnit\Framework\TestCase;

class SignerTest extends TestCase
{
    private const NOW = 1_800_000_000;

    public function test_matches_the_nestjs_test_vector(): void
    {
        // Same vector as apps/ai/src/auth/hmac.spec.ts — proves both sides sign identically.
        $signer = new Signer('test-secret');

        $this->assertSame(
            'sha256=451ae2c22b70fbe2b58607ee05953ff5d1e73bb7ed36e06487f333f30512d0dd',
            $signer->sign('1800000000', '{"document_id":1}'),
        );
    }

    public function test_verifies_its_own_signature(): void
    {
        $signer = new Signer('s');
        $headers = $signer->headersFor('{"a":1}', self::NOW);

        $this->assertTrue($signer->verify(
            $headers[Signer::TIMESTAMP_HEADER],
            $headers[Signer::SIGNATURE_HEADER],
            '{"a":1}',
            self::NOW,
        ));
    }

    public function test_rejects_tampering_wrong_secret_and_replays(): void
    {
        $signer = new Signer('s');
        $ts = (string) self::NOW;
        $sig = $signer->sign($ts, 'body');

        $this->assertFalse($signer->verify($ts, $sig, 'other body', self::NOW));
        $this->assertFalse((new Signer('different'))->verify($ts, $sig, 'body', self::NOW));
        $this->assertFalse($signer->verify($ts, $sig, 'body', self::NOW + 301));
        $this->assertFalse($signer->verify(null, null, 'body', self::NOW));
        $this->assertFalse((new Signer(''))->verify($ts, (new Signer(''))->sign($ts, 'body'), 'body', self::NOW));
    }
}
