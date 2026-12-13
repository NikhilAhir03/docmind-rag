<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\UsageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class UsageController extends Controller
{
    public function __invoke(Request $request, UsageService $usage): JsonResponse
    {
        return response()->json(['data' => $usage->summary($request->user())]);
    }
}
