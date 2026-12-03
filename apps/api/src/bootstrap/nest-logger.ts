import type { LoggerService } from '@nestjs/common';
import type { Logger } from '@offscreen/observability';

/** Only a short identifier-like context (a class name) is logged; stacks and messages never are. */
const CONTEXT = /^[A-Za-z][\w.]{0,63}$/;
const safeContext = (value: unknown): string | undefined =>
  typeof value === 'string' && CONTEXT.test(value) ? value : undefined;

/**
 * Nest framework diagnostics reduced to a fixed safe record: a validated context name
 * only, never the message or stack, which may carry request or user data.
 */
export class NestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}
  log(): void {}
  debug(): void {}
  verbose(): void {}
  warn(_message: unknown, context?: string): void {
    this.logger.warn({ context: safeContext(context) }, 'nest warning');
  }
  error(_message: unknown, ...rest: unknown[]): void {
    this.logger.error({ context: safeContext(rest.at(-1)) }, 'nest error');
  }
}
