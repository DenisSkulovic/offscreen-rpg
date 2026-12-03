import { Inject, Injectable } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../database-token.js';

@Injectable()
export class DatabaseLifecycle {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  onApplicationShutdown() {
    return this.database.close();
  }
}