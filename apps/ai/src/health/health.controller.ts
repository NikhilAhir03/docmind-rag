import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { EMBEDDINGS, type EmbeddingProvider } from '../embeddings/embeddings.js';
import { LLM, type LlmProvider } from '../llm/llm.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    @Inject(EMBEDDINGS) private readonly embeddings: EmbeddingProvider,
    @Inject(LLM) private readonly llm: LlmProvider,
  ) {}

  @Get()
  async check() {
    const database = await this.db.ping();
    const body = {
      status: database ? 'ok' : 'degraded',
      database,
      embeddings: { provider: this.embeddings.name, model: this.embeddings.model, dimensions: this.embeddings.dimensions },
      llm: { provider: this.llm.name, model: this.llm.model },
    };
    if (!database) throw new ServiceUnavailableException(body);
    return body;
  }
}
