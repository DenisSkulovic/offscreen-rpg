import type { LoggerService } from '@nestjs/common';
import type { Logger } from '@offscreen/observability';

/**
 * Nest framework diagnostics reduced to a fixed safe record: never the message, context
 * or stack, any of which may carry request or user data.
 */
export class NestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}
  log(): void {
    void 0;
  }
  debug(): void {
    void 0;
  }
  verbose(): void {
    void 0;
  }
  warn(_message: unknown, _context?: string): void {
    this.logger.warn({}, 'nest warning');
  }
  error(_message: unknown, ..._rest: unknown[]): void {
    this.logger.error({}, 'nest error');
  }
}
