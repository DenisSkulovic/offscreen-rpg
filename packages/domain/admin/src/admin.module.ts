import { createUserDirectory } from '@offscreen/authn';
import type { Db } from '@offscreen/db';
import { createAdministrationServices } from '@offscreen/usage/administration';
import { AccessRepository } from './access/access.repository.js';
import { AccessService } from './access/access.service.js';
import {
  FailureLog,
  type ReportFailure,
} from './failures/failure-log.client.js';
import { LocalSetupService } from './local-setup/local-setup.service.js';
import { LoginRightsRepository } from './local-setup/login-rights.repository.js';
import { ProfileFileClient } from './local-setup/profile-file.client.js';
import { AdminOperationsService } from './operations/admin-operations.service.js';
import { AccountReadingService } from './reading/account-reading.service.js';
import type { AdminGrant } from './schemas/index.js';
import { SpendingControlService } from './spending/spending-control.service.js';
import { UsageClient } from './usage/usage.client.js';

/** What local setup and API startup use before any grant or Usage login exists. */
export function createAdminLoginServices() {
  return {
    localSetup: new LocalSetupService(
      new LoginRightsRepository(),
      new ProfileFileClient(),
    ),
  };
}

/**
 * Everything the API may ask of local administration. Grants are fixed for the
 * life of the process.
 */
export function createAdminServices({
  db,
  usageDb,
  environment,
  grants,
  now = () => new Date(),
  reportFailure = () => {
    void 0;
  },
}: {
  db: Db;
  /** The `game_admin_allowance` login. */
  usageDb: Db;
  environment: string;
  grants: readonly AdminGrant[];
  now?: () => Date;
  reportFailure?: ReportFailure;
}): AdminOperationsService {
  const log = new FailureLog(reportFailure);
  const users = createUserDirectory(db);
  const records = new AccessRepository(db, usageDb, environment);
  const access = new AccessService(
    { environment, grants },
    now,
    log,
    records,
    users,
  );
  const usage = new UsageClient(usageDb, createAdministrationServices());
  return new AdminOperationsService(
    new AccountReadingService(access, usage, users),
    new SpendingControlService(access, usage, log),
    log,
    () => performance.now(),
  );
}
