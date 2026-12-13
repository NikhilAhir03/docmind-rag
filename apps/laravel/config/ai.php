<?php

return [
    // Where Laravel reaches the NestJS AI service.
    'url' => rtrim(env('AI_SERVICE_URL', 'http://localhost:3000'), '/'),

    // Shared HMAC secret. Must match AI_SERVICE_SECRET in apps/ai/.env.
    'secret' => env('AI_SERVICE_SECRET', ''),

    // Base URL the AI service uses to call back into Laravel
    // (inside Docker this is the container name, not localhost).
    'callback_base_url' => rtrim(env('AI_CALLBACK_BASE_URL', env('APP_URL', 'http://localhost:8000')), '/'),

    'timeout' => (int) env('AI_SERVICE_TIMEOUT', 10),

    // Answers can take a while to stream; this is the total time allowed.
    'ask_timeout' => (int) env('AI_ASK_TIMEOUT', 120),

    // Max upload size in kilobytes (20 MB).
    'max_upload_kb' => (int) env('DOCUMENT_MAX_UPLOAD_KB', 20480),

    'limits' => [
        // Questions per user per minute (burst protection).
        'questions_per_minute' => (int) env('QUESTIONS_PER_MINUTE', 10),
        // Questions per user per day (cost protection). 0 = unlimited.
        'questions_per_day' => (int) env('QUESTIONS_PER_DAY', 100),
        // Documents per user.
        'max_documents' => (int) env('MAX_DOCUMENTS_PER_USER', 50),
    ],

    // Price of the configured LLM in USD per 1 million tokens, used for cost tracking.
    // Copy the current numbers from your provider's pricing page. 0 for local models.
    'pricing' => [
        'input_per_million' => (float) env('LLM_PRICE_INPUT_PER_MTOK', 0),
        'output_per_million' => (float) env('LLM_PRICE_OUTPUT_PER_MTOK', 0),
    ],
];
