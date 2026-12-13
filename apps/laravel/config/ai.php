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

    // Max upload size in kilobytes (20 MB).
    'max_upload_kb' => (int) env('DOCUMENT_MAX_UPLOAD_KB', 20480),
];
