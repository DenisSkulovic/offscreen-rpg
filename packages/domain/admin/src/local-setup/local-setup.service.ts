import type { Executor } from '@offscreen/db';
import { compareRights, expectedAllowanceRights } from './grant-file.rules.js';
import {
  parseLocalAdminProfile,
  type ExpectedLocalAdmin,
  type LocalAdminProfile,
} from './local-profile.rules.js';
import type { LoginRightsRepository } from './login-rights.repository.js';
import type { ProfileFileClient } from './profile-file.client.js';

/**
 * This checkout's local operator profile and database logins. Local setup and the Admin API
 * both check them before trusting them, before any grant or login exists.
 */
export class LocalSetupService {
  constructor(
    private readonly rights: LoginRightsRepository,
    private readonly files: ProfileFileClient,
  ) {}

  readProfile(path: string, expected: ExpectedLocalAdmin): LocalAdminProfile {
    return parseLocalAdminProfile(this.files.readPrivateFile(path), expected);
  }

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
