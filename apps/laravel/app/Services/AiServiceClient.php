<?php

namespace App\Services;

use App\Models\Document;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\RequestException;
use Psr\Http\Message\StreamInterface;

/**
 * Signed HTTP client for the NestJS AI service.
 */
class AiServiceClient
{
    public function __construct(
        private readonly HttpFactory $http,
        private readonly Signer $signer,
        private readonly string $baseUrl,
        private readonly string $callbackBaseUrl,
        private readonly int $timeout = 10,
        private readonly int $askTimeout = 120,
    ) {}

    /**
     * Ask the AI service to extract, chunk and embed a document.
     *
     * @return array{status: string, document_id: int}
     *
     * @throws RequestException
     */
    public function ingest(Document $document): array
    {
        return $this->signed($this->json([
            'document_id' => $document->id,
            'storage_path' => $document->storage_path,
            'mime_type' => $document->mime_type,
            'callback_url' => $this->callbackBaseUrl.route('internal.documents.status', $document, absolute: false),
        ]), $this->timeout)
            ->post($this->baseUrl.'/ingest')
            ->throw()
            ->json();
    }

    /**
     * Remove a document's chunks and embeddings from pgvector.
     *
     * @throws RequestException
     */
    public function deleteChunks(Document $document): void
    {
        $this->http
            ->withHeaders($this->signer->headersFor(''))
            ->acceptJson()
            ->timeout($this->timeout)
            ->delete($this->baseUrl."/documents/{$document->id}/chunks")
            ->throw();
    }

    /**
     * Start a streamed answer. Returns the raw server-sent-events body.
     *
     * @param  array{question: string, documents: list<array{id: int, name: string}>, history: list<array{role: string, content: string}>}  $payload
     *
     * @throws RequestException
     */
    public function ask(array $payload): StreamInterface
    {
        return $this->signed($this->json($payload), $this->askTimeout)
            ->withOptions(['stream' => true])
            ->accept('text/event-stream')
            ->post($this->baseUrl.'/ask')
            ->throw()
            ->toPsrResponse()
            ->getBody();
    }

    private function json(array $payload): string
    {
        return json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    /** Signs the exact bytes we send, so the receiver can verify them as-is. */
    private function signed(string $body, int $timeout): PendingRequest
    {
        return $this->http
            ->withHeaders($this->signer->headersFor($body))
            ->acceptJson()
            ->timeout($timeout)
            ->withBody($body, 'application/json');
    }
}
