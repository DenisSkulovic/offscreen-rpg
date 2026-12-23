import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Controller, Get, Inject } from '@nestjs/common';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../host/host.providers.js';
import { AuthOperations } from '../modules/auth/auth-operations.state.js';
import { Public } from '../modules/auth/auth.guard.js';
import { DescribeRoute } from '../openapi/route-description.mapper.js';

const liveSchema = z.strictObject({ status: z.string() });

/** Container probes. Served outside the `/api` prefix and never reached through the Gateway. */
@ApiTags('Health')
@Controller('healthz')
@Public()
// A refused probe would take a healthy process out of service (API-28).
@SkipThrottle({ route: true })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    @Inject(DATABASE) private readonly database: Database,
    private readonly operations: AuthOperations,
  ) {}

  /** Liveness never depends on a remote service. */
  @Get('live')
  @DescribeRoute({
    summary: 'Says that the process runs',
    answer: liveSchema,
    refuses: [],
  })
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @HealthCheck()
  @ApiOperation({ summary: 'Says whether the API can take requests' })
  ready() {
    return this.health.check([
      async () => {
        const session = this.indicators.check('database');
        try {
          // Tracked so shutdown never closes the database under a probe; refused once shutdown begins.
          await this.operations.run(() => this.database.checkConnection());
          return session.up();
        } catch {
          return session.down();
        }
      },
    ]);
  }
}
