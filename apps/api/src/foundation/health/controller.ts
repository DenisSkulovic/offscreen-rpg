/**
 * Three empty-body health probes. 200 when the matching FoundationState
 * predicate holds, otherwise 503. No JSON, no detail, no admission slot.
 * Paths are relative to the single global prefix (see app.module.ts).
 */
import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import { applyStaticHeaders } from '../http/errors.js';
import type { FoundationState } from './state.js';

/** DI token for the process-owned FoundationState. */
export const FOUNDATION_STATE = Symbol('FOUNDATION_STATE');

@Controller('health')
export class HealthController {
  constructor(@Inject(FOUNDATION_STATE) private readonly state: FoundationState) {}

  private reply(res: Response, ok: boolean): void {
    if (res.headersSent || res.writableEnded) return;
    applyStaticHeaders(res);
    res.statusCode = ok ? 200 : 503;
    res.setHeader('Content-Length', '0');
    res.end();
  }

  @Get('startup')
  startup(@Res() res: Response): void {
    this.reply(res, this.state.startup());
  }

  @Get('ready')
  ready(@Res() res: Response): void {
    this.reply(res, this.state.ready());
  }

  @Get('live')
  live(@Res() res: Response): void {
    this.reply(res, this.state.live());
  }
}
