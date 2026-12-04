import { Inject, Injectable } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE, ON_SHUTDOWN } from '../database-token.js';
import { AuthOperations } from '../modules/auth/auth-operations.js';

/** Native shutdown order: Nest stops accepting and drains, admitted auth work settles, the database closes, then telemetry. */
@Injectable()
export class DatabaseLifecycle {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(ON_SHUTDOWN)
    private readonly onShutdown: (() => Promise<void>) | undefined,
    private readonly operations: AuthOperations,
  ) {}

  async onApplicationShutdown() {
    try {
      // Never close the database under a live borrower.
      await this.operations.settled();
      await this.database.close();
    } finally {
      await this.onShutdown?.();
    }
  }
}
