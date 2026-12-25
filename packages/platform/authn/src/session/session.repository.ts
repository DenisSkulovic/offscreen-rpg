import type { Db } from '@offscreen/db';
import { lt } from 'drizzle-orm';

import { session, verification } from '../db/auth.table.js';

/** The sessions and the OAuth state nobody can use any more. */
export class SessionRepository {
  constructor(private readonly db: Db) {}

  async deleteExpired(now: Date): Promise<void> {
    await this.db.delete(session).where(lt(session.expiresAt, now));
    await this.db.delete(verification).where(lt(verification.expiresAt, now));
  }
}
