<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ConversationResource;
use App\Models\Conversation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

class ConversationController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $conversations = $request->user()
            ->conversations()
            ->with('documents:id,original_name,status')
            ->latest('updated_at')
            ->paginate(30);

        return ConversationResource::collection($conversations);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();

        $data = $request->validate([
            'document_ids' => ['required', 'array', 'min:1', 'max:20'],
            // Only the user's own documents can be attached.
            'document_ids.*' => ['integer', 'distinct', Rule::exists('documents', 'id')->where('user_id', $user->id)],
            'title' => ['nullable', 'string', 'max:255'],
        ]);

        $conversation = $user->conversations()->create(['title' => $data['title'] ?? null]);
        $conversation->documents()->attach($data['document_ids']);

        return (new ConversationResource($conversation->load('documents', 'messages')))
            ->response()
            ->setStatusCode(201);
    }

    public function show(Request $request, Conversation $conversation): ConversationResource
    {
        $this->ensureOwner($request, $conversation);

        return new ConversationResource($conversation->load('documents', 'messages'));
    }

    public function destroy(Request $request, Conversation $conversation): Response
    {
        $this->ensureOwner($request, $conversation);
        $conversation->delete();

        return response()->noContent();
    }

    private function ensureOwner(Request $request, Conversation $conversation): void
    {
        abort_unless($conversation->user_id === $request->user()->id, 404);
    }
}
