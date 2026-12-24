import type { Db } from '@offscreen/db';
import { eq, inArray } from 'drizzle-orm';
import { user } from '../db/auth.table.js';

const accountColumns = {
  id: user.id,
  name: user.name,
  createdAt: user.createdAt,
};

export class UserRepository {
  constructor(private readonly db: Db) {}

  findByIds(userIds: readonly string[]) {
    return this.db
      .select(accountColumns)
      .from(user)
      .where(inArray(user.id, [...userIds]));
  }

  async findById(userId: string) {
    const [row] = await this.db
      .select(accountColumns)
      .from(user)
      .where(eq(user.id, userId));
    return row;
  }

  /** At most two: enough to tell one from several. */
  findIdsByEmail(email: string) {
    return this.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email))
      .limit(2);
  }
}
