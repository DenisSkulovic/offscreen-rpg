import type { Executor } from '@offscreen/db';
import { compareRights, expectedAllowanceRights } from './grant-file.rules.js';
import type { LoginRightsRepository } from './login-rights.repository.js';

/** Local setup and the Admin API both check a login before trusting it. */
export class DatabaseLoginService {
  constructor(private readonly rights: LoginRightsRepository) {}

  /** What is wrong with the API's ordinary login; an empty list means nothing is. */
  checkRuntimeDatabaseRole(db: Executor): Promise<string[]> {
    return this.rights.listRuntimeProblems(db);
  }

  /** Whether the allowance login exists at all. */
  allowanceRoleExists(db: Executor): Promise<boolean> {
    return this.rights.allowanceRoleExists(db);
  }

  /** What the allowance login has beyond, or lacks against, the grant file. */
  async checkAllowanceDatabaseRole(db: Executor, grantSql: string) {
    const expected = expectedAllowanceRights(grantSql);
    return compareRights(expected, await this.rights.listAllowanceRights(db));
  }
}
