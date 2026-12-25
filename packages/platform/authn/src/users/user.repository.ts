import type { Db } from '@offscreen/db';
import { eq, inArray } from 'drizzle-orm';

import { user } from '../db/auth.table.js';
import type { UserRow } from './user-summary.mapper.js';

const SUMMARY_COLUMNS = {
  id: user.id,
  name: user.name,
  createdAt: user.createdAt,
};

/** Reads the users, as far as Admin may know them. */
export class UserRepository {
  constructor(private readonly db: Db) {}

  async listByIds(userIds: readonly string[]): Promise<readonly UserRow[]> {
    return await this.db
      .select(SUMMARY_COLUMNS)
      .from(user)
      .where(inArray(user.id, [...userIds]));
  }

  async findById(userId: string): Promise<UserRow | undefined> {
    const [row] = await this.db
      .select(SUMMARY_COLUMNS)
      .from(user)
      .where(eq(user.id, userId));
    return row;
  }

  async findIdByEmail(email: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email));
    return row?.id;
  }
}
