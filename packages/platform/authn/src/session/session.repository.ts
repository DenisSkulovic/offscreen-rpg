import type { Db } from '@offscreen/db';
import { lt } from 'drizzle-orm';
import { session } from '../db/auth.table.js';

export class SessionRepository {
  constructor(private readonly db: Db) {}

  /** Sessions nobody can use any more. The SDK deletes an expired session only when it is read again. */
  async deleteExpired(): Promise<void> {
    await this.db.delete(session).where(lt(session.expiresAt, new Date()));
  }
}
