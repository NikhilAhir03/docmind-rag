import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { HmacGuard } from '../auth/hmac.guard.js';
import { parseIngestRequest } from './ingest.dto.js';
import { IngestService } from './ingest.service.js';

@Controller('ingest')
@UseGuards(HmacGuard)
export class IngestController {
  constructor(private readonly ingest: IngestService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  create(@Body() body: unknown) {
    return this.ingest.accept(parseIngestRequest(body));
  }
}
