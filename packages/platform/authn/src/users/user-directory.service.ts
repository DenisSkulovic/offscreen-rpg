import type { UserRepository } from './user.repository.js';
import {
  toUserSummary,
  type UserSummaryForAdmin,
} from './user-summary.mapper.js';

/*
 * What AuthN tells local administration about users: ID, display name and sign-up
 * time. Nothing here decides who may ask; the Admin package checks that first.
 */
export class UserDirectoryService {
  constructor(private readonly users: UserRepository) {}

  /** Only the listed users. Unknown IDs are left out; no IDs means no query. */
  async readSummaries(
    userIds: readonly string[],
  ): Promise<UserSummaryForAdmin[]> {
    if (userIds.length === 0) {
      return [];
    }
    const rows = await this.users.findByIds(userIds);
    return rows.map(toUserSummary);
  }

  async readSummary(userId: string): Promise<UserSummaryForAdmin | undefined> {
    const row = await this.users.findById(userId);
    return row && toUserSummary(row);
  }

  /**
   * For the offline local setup command only: the ID of the one user signed up with
   * exactly this email.
   */
  async findUserIdByEmail(email: string): Promise<string | undefined> {
    const rows = await this.users.findIdsByEmail(email);
    return rows.length === 1 ? rows[0]?.id : undefined;
  }
}
