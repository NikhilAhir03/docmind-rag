<?php

namespace App\Http\Controllers\Api;

use App\Enums\DocumentStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\DocumentResource;
use App\Models\Document;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Called by the AI service (signed with HMAC) to report ingestion progress.
 */
class InternalDocumentStatusController extends Controller
{
    public function __invoke(Request $request, Document $document): DocumentResource
    {
        $data = $request->validate([
            'status' => ['required', Rule::enum(DocumentStatus::class)->except([DocumentStatus::Uploaded])],
            'chunk_count' => ['nullable', 'integer', 'min:0'],
            'error' => ['nullable', 'string', 'max:2000'],
        ]);

        $document->update([
            'status' => $data['status'],
            'chunk_count' => $data['chunk_count'] ?? $document->chunk_count,
            'error' => $data['error'] ?? null,
        ]);

        return new DocumentResource($document);
    }
}
