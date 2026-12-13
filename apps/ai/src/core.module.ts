import { Global, Module } from '@nestjs/common';
import { ChunkRepository } from './chunks/chunk.repository.js';
import { APP_CONFIG, loadConfig, type AppConfig } from './config/app-config.js';
import { DatabaseService } from './database/database.service.js';
import { createEmbeddingProvider, EMBEDDINGS } from './embeddings/embeddings.js';
import { createLlmProvider, LLM } from './llm/llm.js';
import { createObjectStorage, OBJECT_STORAGE } from './storage/object-storage.js';

/** Shared infrastructure: config, database, storage and AI providers. */
@Global()
@Module({
  providers: [
    { provide: APP_CONFIG, useFactory: () => loadConfig() },
    DatabaseService,
    ChunkRepository,
    {
      provide: OBJECT_STORAGE,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig) => createObjectStorage(c.storage),
    },
    { provide: EMBEDDINGS, inject: [APP_CONFIG], useFactory: (c: AppConfig) => createEmbeddingProvider(c) },
    { provide: LLM, inject: [APP_CONFIG], useFactory: (c: AppConfig) => createLlmProvider(c) },
  ],
  exports: [APP_CONFIG, DatabaseService, ChunkRepository, OBJECT_STORAGE, EMBEDDINGS, LLM],
})
export class CoreModule {}
