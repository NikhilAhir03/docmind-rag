import { Controller, Delete, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { HmacGuard } from '../auth/hmac.guard.js';
import { ChunkRepository } from '../chunks/chunk.repository.js';

@Controller('documents')
@UseGuards(HmacGuard)
export class DocumentsController {
  constructor(private readonly chunks: ChunkRepository) {}

  /** Called by Laravel when a user deletes a document. */
  @Delete(':id/chunks')
  async deleteChunks(@Param('id', ParseIntPipe) id: number) {
    return { document_id: id, deleted: await this.chunks.deleteForDocument(id) };
  }
}
