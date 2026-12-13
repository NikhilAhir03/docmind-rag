import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verify } from './hmac.js';

/** Only lets through requests signed by Laravel with AI_SERVICE_SECRET. */
@Injectable()
export class HmacGuard implements CanActivate {
  private readonly logger = new Logger(HmacGuard.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    const result = verify(
      this.config.serviceSecret,
      req.header(TIMESTAMP_HEADER),
      req.header(SIGNATURE_HEADER),
      req.rawBody ?? Buffer.alloc(0),
    );

    if (!result.ok) {
      this.logger.warn(`Rejected ${req.method} ${req.url}: ${result.reason}`);
      throw new UnauthorizedException('Invalid request signature');
    }
    return true;
  }
}
