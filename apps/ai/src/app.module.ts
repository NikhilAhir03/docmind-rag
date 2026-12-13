import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AskModule } from './ask/ask.module.js';
import { CoreModule } from './core.module.js';
import { HealthController } from './health/health.controller.js';
import { IngestModule } from './ingest/ingest.module.js';

@Module({
  imports: [
    // Loads apps/ai/.env into process.env for local (non-Docker) runs.
    ConfigModule.forRoot({ isGlobal: true }),
    CoreModule,
    IngestModule,
    AskModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
