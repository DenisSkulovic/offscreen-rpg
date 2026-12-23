import { lt } from 'drizzle-orm';
import { session } from '../db/auth.table.js';
import { toDrizzle, type AuthDatabase } from '../db/drizzle.mapper.js';

export class SessionRepository {
  constructor(private readonly db: AuthDatabase) {}

  /** Sessions nobody can use any more. The SDK deletes an expired session only when it is read again. */
  async deleteExpired(): Promise<void> {
    await toDrizzle(this.db)
      .delete(session)
      .where(lt(session.expiresAt, new Date()));
  }
}
