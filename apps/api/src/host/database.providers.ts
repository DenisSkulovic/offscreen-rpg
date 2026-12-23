import { Inject, Injectable } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE, LOCAL_ADMIN, ON_SHUTDOWN } from './host.providers.js';
import type { LocalAdmin } from '../modules/admin/admin.module.js';
import { AuthOperations } from '../modules/auth/auth-operations.state.js';

/** Native shutdown order: Nest stops accepting and drains, admitted auth and Admin work settles, the database pools close, then telemetry. */
@Injectable()
export class DatabaseLifecycle {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(ON_SHUTDOWN)
    private readonly onShutdown: (() => Promise<void>) | undefined,
    private readonly operations: AuthOperations,
    @Inject(LOCAL_ADMIN) private readonly admin: LocalAdmin | undefined,
  ) {}

  /** Runs before Nest stops the HTTP server: no new staff request is admitted from here on. */
  beforeApplicationShutdown() {
    this.admin?.operations.stopAdmission();
  }

  async onApplicationShutdown() {
    try {
      // Never close the database under a live borrower.
      await this.operations.settled();
      await this.admin?.operations.settled();
      try {
        await this.admin?.close();
      } finally {
        await this.database.close();
      }
    } finally {
      await this.onShutdown?.();
    }
  }
}
