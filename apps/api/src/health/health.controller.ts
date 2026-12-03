import { Controller, Get, Inject } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
} from '@nestjs/terminus';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../database-token.js';

/** Container probes. Served outside the `/api` prefix and never reached through the Gateway. */
@Controller('healthz')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    @Inject(DATABASE) private readonly database: Database,
  ) {}

  /** Liveness never depends on a remote service. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  ready() {
    return this.health.check([
      async () => {
        const session = this.indicators.check('database');
        try {
          await this.database.checkConnection();
          return session.up();
        } catch {
          return session.down();
        }
      },
    ]);
  }
}
