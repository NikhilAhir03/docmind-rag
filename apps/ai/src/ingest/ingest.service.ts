import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { CallbackClient } from './callback.client.js';
import type { IngestRequest } from './ingest.dto.js';
import { IngestPipeline, userFacingError } from './ingest.pipeline.js';

export interface IngestAccepted {
  status: 'queued';
  document_id: number;
}

/**
 * Accepts ingest jobs and runs them in the background with limited concurrency,
 * reporting the result to Laravel's signed callback URL.
 *
 * The queue is in memory on purpose: Laravel is the source of truth, and its
 * `documents:retry-stale` command re-sends anything stuck if this service restarts.
 */
@Injectable()
export class IngestService implements OnModuleDestroy {
  private readonly logger = new Logger(IngestService.name);
  private readonly waiting: IngestRequest[] = [];
  private readonly active = new Set<number>();
  private readonly running = new Set<Promise<void>>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly pipeline: IngestPipeline,
    private readonly callbacks: CallbackClient,
  ) {}

  accept(req: IngestRequest): IngestAccepted {
    const duplicate =
      this.active.has(req.document_id) || this.waiting.some((w) => w.document_id === req.document_id);
    if (!duplicate) {
      this.waiting.push(req);
      this.pump();
    }
    return { status: 'queued', document_id: req.document_id };
  }

  /** Resolves once every queued and running job has finished (used by tests and shutdown). */
  async drain(): Promise<void> {
    while (this.running.size > 0 || this.waiting.length > 0) {
      await Promise.race(this.running);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.drain();
  }

  private pump(): void {
    while (this.active.size < this.config.ingestConcurrency && this.waiting.length > 0) {
      const job = this.waiting.shift()!;
      this.active.add(job.document_id);
      const p = this.process(job).finally(() => {
        this.active.delete(job.document_id);
        this.running.delete(p);
        this.pump();
      });
      this.running.add(p);
    }
  }

  private async process(job: IngestRequest): Promise<void> {
    try {
      const result = await this.pipeline.run(job);
      await this.callbacks.send(job.callback_url, { status: 'ready', chunk_count: result.chunks });
    } catch (err) {
      this.logger.error(`Ingest failed for document ${job.document_id}: ${(err as Error).stack ?? err}`);
      await this.callbacks.send(job.callback_url, { status: 'failed', error: userFacingError(err) });
    }
  }
}
