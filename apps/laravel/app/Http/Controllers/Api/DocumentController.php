<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\DocumentResource;
use App\Jobs\ProcessDocument;
use App\Models\Document;
use App\Services\AiServiceClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Throwable;

class DocumentController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $documents = $request->user()
            ->documents()
            ->latest()
            ->paginate(50);

        return DocumentResource::collection($documents);
    }

    public function store(Request $request): JsonResponse
    {
        $extensions = implode(',', array_keys(Document::SUPPORTED_TYPES));
        $user = $request->user();

        $request->validate([
            'file' => ['required', 'file', 'max:'.config('ai.max_upload_kb'), "mimes:{$extensions}", "extensions:{$extensions}"],
        ]);

        $limit = (int) config('ai.limits.max_documents');
        if ($limit > 0 && $user->documents()->count() >= $limit) {
            return response()->json([
                'message' => "You can keep up to {$limit} documents. Delete one to upload another.",
            ], 422);
        }

        $file = $request->file('file');
        $disk = config('filesystems.default');
        $extension = strtolower($file->getClientOriginalExtension());

        $path = $file->store("documents/{$user->id}", $disk);

        $document = $user->documents()->create([
            'original_name' => $file->getClientOriginalName(),
            'storage_disk' => $disk,
            'storage_path' => $path,
            'mime_type' => Document::SUPPORTED_TYPES[$extension],
            'size_bytes' => $file->getSize(),
        ]);

        ProcessDocument::dispatch($document);

        return (new DocumentResource($document))
            ->response()
            ->setStatusCode(201);
    }

    public function show(Request $request, Document $document): DocumentResource
    {
        $this->ensureOwner($request, $document);

        return new DocumentResource($document);
    }

    public function destroy(Request $request, Document $document, AiServiceClient $ai): Response
    {
        $this->ensureOwner($request, $document);

        try {
            $ai->deleteChunks($document);
        } catch (Throwable $e) {
            // Orphaned chunks are harmless (search is always filtered by document id),
            // so don't block the user's delete on it.
            Log::warning('Could not delete chunks', ['document_id' => $document->id, 'error' => $e->getMessage()]);
        }

        Storage::disk($document->storage_disk)->delete($document->storage_path);
        $document->delete();

        return response()->noContent();
    }

    /** 404 (not 403) so users can't probe which document IDs exist. */
    private function ensureOwner(Request $request, Document $document): void
    {
        abort_unless($document->user_id === $request->user()->id, 404);
    }
}
