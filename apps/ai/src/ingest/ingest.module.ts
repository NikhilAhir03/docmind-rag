import { Module } from '@nestjs/common';
import { CallbackClient } from './callback.client.js';
import { DocumentsController } from './documents.controller.js';
import { IngestController } from './ingest.controller.js';
import { IngestPipeline } from './ingest.pipeline.js';
import { IngestService } from './ingest.service.js';

@Module({
  controllers: [IngestController, DocumentsController],
  providers: [IngestService, IngestPipeline, CallbackClient],
  exports: [IngestPipeline],
})
export class IngestModule {}
