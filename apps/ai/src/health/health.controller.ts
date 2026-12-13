import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async check() {
    const database = await this.db.ping();
    const body = { status: database ? 'ok' : 'degraded', database };
    if (!database) throw new ServiceUnavailableException(body);
    return body;
  }
}
