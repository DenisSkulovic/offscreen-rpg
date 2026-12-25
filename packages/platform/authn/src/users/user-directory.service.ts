import type { UserRepository } from './user.repository.js';
import type { UserSummaryForAdmin } from './user-summary.mapper.js';
import { toUserSummary } from './user-summary.mapper.js';

/** What administration may know about users. Admin decides who may ask before it calls. */
export class UserDirectoryService {
  constructor(
    private readonly users: Pick<
      UserRepository,
      'listByIds' | 'findById' | 'findIdByEmail'
    >,
  ) {}

  async listSummaries(
    userIds: readonly string[],
  ): Promise<readonly UserSummaryForAdmin[]> {
    if (userIds.length === 0) {
      return [];
    }
    const rows = await this.users.listByIds(userIds);
    return rows.map(toUserSummary);
  }

  async findSummary(userId: string): Promise<UserSummaryForAdmin | undefined> {
    const row = await this.users.findById(userId);
    return row === undefined ? undefined : toUserSummary(row);
  }

  /** Only for the local administration setup, which knows its operator by email. */
  async findUserIdByEmail(email: string): Promise<string | undefined> {
    return await this.users.findIdByEmail(email);
  }
}
