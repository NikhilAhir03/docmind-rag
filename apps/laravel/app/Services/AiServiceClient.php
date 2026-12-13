<?php

namespace App\Services;

use App\Models\Document;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Client\RequestException;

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
        return $this->post('/ingest', [
            'document_id' => $document->id,
            'storage_path' => $document->storage_path,
            'mime_type' => $document->mime_type,
            'callback_url' => $this->callbackBaseUrl.route('internal.documents.status', $document, absolute: false),
        ]);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     *
     * @throws RequestException
     */
    private function post(string $path, array $payload): array
    {
        // Sign the exact bytes we send, so the receiver can verify them as-is.
        $body = json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);

        return $this->http
            ->withHeaders($this->signer->headersFor($body))
            ->acceptJson()
            ->timeout($this->timeout)
            ->withBody($body, 'application/json')
            ->post($this->baseUrl.$path)
            ->throw()
            ->json();
    }
}
