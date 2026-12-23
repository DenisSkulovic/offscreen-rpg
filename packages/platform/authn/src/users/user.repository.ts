import { eq, inArray } from 'drizzle-orm';
import { user } from '../db/auth.table.js';
import { toDrizzle, type AuthDatabase } from '../db/drizzle.mapper.js';

const accountColumns = {
  id: user.id,
  name: user.name,
  createdAt: user.createdAt,
};

export class UserRepository {
  constructor(private readonly db: AuthDatabase) {}

  findByIds(userIds: readonly string[]) {
    return toDrizzle(this.db)
      .select(accountColumns)
      .from(user)
      .where(inArray(user.id, [...userIds]));
  }

  async findById(userId: string) {
    const [row] = await toDrizzle(this.db)
      .select(accountColumns)
      .from(user)
      .where(eq(user.id, userId));
    return row;
  }

  /** At most two: enough to tell one from several. */
  findIdsByEmail(email: string) {
    return toDrizzle(this.db)
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email))
      .limit(2);
  }
}
