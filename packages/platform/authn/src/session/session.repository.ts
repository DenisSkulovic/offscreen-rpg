import type { Db } from '@offscreen/db';
import { lt } from 'drizzle-orm';

import { session } from '../db/auth.table.js';

/** The sessions nobody can use any more. The SDK deletes one only when its cookie comes back. */
export class SessionRepository {
  constructor(private readonly db: Db) {}

  async deleteExpired(now: Date): Promise<void> {
    await this.db.delete(session).where(lt(session.expiresAt, now));
  }
}
