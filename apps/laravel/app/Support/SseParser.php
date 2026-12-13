<?php

namespace App\Support;

/**
 * Incremental parser for server-sent events.
 * Feed it bytes as they arrive; it returns each complete event once.
 */
class SseParser
{
    private string $buffer = '';

    /**
     * @return list<array{event: string, data: mixed}>
     */
    public function push(string $bytes): array
    {
        $this->buffer .= str_replace("\r\n", "\n", $bytes);
        $events = [];

        while (($end = strpos($this->buffer, "\n\n")) !== false) {
            $block = substr($this->buffer, 0, $end);
            $this->buffer = substr($this->buffer, $end + 2);

            $event = 'message';
            $data = [];
            foreach (explode("\n", $block) as $line) {
                if (str_starts_with($line, 'event:')) {
                    $event = trim(substr($line, 6));
                } elseif (str_starts_with($line, 'data:')) {
                    $data[] = ltrim(substr($line, 5));
                }
            }

            if ($data !== []) {
                $events[] = ['event' => $event, 'data' => json_decode(implode("\n", $data), true)];
            }
        }

        return $events;
    }
}
