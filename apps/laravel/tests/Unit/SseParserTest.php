<?php

namespace Tests\Unit;

use App\Support\SseParser;
use PHPUnit\Framework\TestCase;

class SseParserTest extends TestCase
{
    public function test_parses_events_split_across_network_chunks(): void
    {
        $parser = new SseParser;

        $this->assertSame([], $parser->push("event: tok"));
        $this->assertSame([], $parser->push("en\ndata: {\"text\":\"Hel"));
        $this->assertSame(
            [['event' => 'token', 'data' => ['text' => 'Hello']]],
            $parser->push("lo\"}\n\nevent: done\r\n"),
        );
        $this->assertSame(
            [['event' => 'done', 'data' => ['ok' => true]]],
            $parser->push("data: {\"ok\":true}\r\n\r\n"),
        );
    }

    public function test_returns_several_events_from_one_chunk(): void
    {
        $events = (new SseParser)->push("event: a\ndata: 1\n\nevent: b\ndata: [2]\n\n");

        $this->assertSame([
            ['event' => 'a', 'data' => 1],
            ['event' => 'b', 'data' => [2]],
        ], $events);
    }
}
