import { Body, Controller, Logger, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { HmacGuard } from '../auth/hmac.guard.js';
import { parseAskRequest } from './ask.dto.js';
import { AskService } from './ask.service.js';

/**
 * Streams the answer as server-sent events:
 *   event: sources  -> numbered passages used for the answer
 *   event: token    -> answer text, piece by piece
 *   event: done     -> provider, model, token usage, timings
 *   event: error    -> something failed mid-stream
 */
@Controller('ask')
@UseGuards(HmacGuard)
export class AskController {
  private readonly logger = new Logger(AskController.name);

  constructor(private readonly asks: AskService) {}

  @Post()
  async ask(@Body() body: unknown, @Res() res: Response): Promise<void> {
    const req = parseAskRequest(body); // throws 400 before the stream starts

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Stop paying for tokens if the user closes the tab.
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    const send = (event: string, data: unknown) => {
      if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      for await (const evt of this.asks.ask(req, abort.signal)) {
        if (abort.signal.aborted) break;
        send(evt.event, evt.data);
      }
    } catch (err) {
      if (!abort.signal.aborted) {
        this.logger.error(`Ask failed: ${(err as Error).stack ?? err}`);
        send('error', { message: 'The answer could not be generated. Please try again.' });
      }
    } finally {
      res.end();
    }
  }
}
