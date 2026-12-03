import { Inject, Injectable } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE, ON_SHUTDOWN } from '../database-token.js';

/** Native shutdown order: Nest stops accepting and drains, then the database closes, then telemetry. */
@Injectable()
export class DatabaseLifecycle {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(ON_SHUTDOWN)
    private readonly onShutdown: (() => Promise<void>) | undefined,
  ) {}

  async onApplicationShutdown() {
    try {
      await this.database.close();
    } finally {
      await this.onShutdown?.();
    }
  }
}
