import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  // rawBody is required: the HMAC guard verifies the signature against the
  // exact bytes Laravel sent, not a re-serialised JSON object.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  Logger.log(`DocMind AI service listening on :${port}`, 'Bootstrap');
}

await bootstrap();
