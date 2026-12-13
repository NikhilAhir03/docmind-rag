import { Inject, Injectable, Logger } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../auth/hmac.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';

export interface StatusUpdate {
  status: 'processing' | 'ready' | 'failed';
  chunk_count?: number;
  error?: string;
}

/** Reports ingestion progress back to Laravel, signed with the shared secret. */
@Injectable()
export class CallbackClient {
  private readonly logger = new Logger(CallbackClient.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async send(url: string, update: StatusUpdate, attempts = 3): Promise<boolean> {
    const body = JSON.stringify(update);

    for (let attempt = 1; attempt <= attempts; attempt++) {
      const ts = String(Math.floor(Date.now() / 1000));
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            [TIMESTAMP_HEADER]: ts,
            [SIGNATURE_HEADER]: sign(this.config.serviceSecret, ts, body),
          },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) return true;
        // 4xx (other than 429) will not get better by retrying.
        if (res.status < 500 && res.status !== 429) {
          this.logger.error(`Callback rejected (${res.status}) for ${url}: ${await res.text()}`);
          return false;
        }
        this.logger.warn(`Callback attempt ${attempt} got ${res.status}`);
      } catch (err) {
        this.logger.warn(`Callback attempt ${attempt} failed: ${(err as Error).message}`);
      }
      if (attempt < attempts) await sleep(attempt * 1000);
    }
    return false;
  }
}
