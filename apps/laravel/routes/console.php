<?php

use Illuminate\Support\Facades\Schedule;

// Re-send uploads that got stuck between Laravel and the AI service.
Schedule::command('documents:retry-stale')->everyFiveMinutes()->withoutOverlapping();
