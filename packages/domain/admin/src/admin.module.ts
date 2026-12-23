import type { Db } from '@offscreen/db';
import { createAdministrationServices } from '@offscreen/usage/administration';
import { AccountLookupService } from './accounts/account-lookup.service.js';
import { AccountsService } from './accounts/accounts.service.js';
import type { AdminGrant } from './admin.schema.js';
import { AccessService } from './authorizing/access.service.js';
import { AuditRepository } from './authorizing/audit.repository.js';
import { DatabaseClockRepository } from './authorizing/database-clock.repository.js';
import { DisclosureReleaseService } from './authorizing/disclosure-release.service.js';
import { PermissionService } from './authorizing/permission.service.js';
import { ChangeAdmissionService } from './changing-usage/change-admission.service.js';
import { SpendingControlService } from './changing-usage/spending-control.service.js';
import { UsageChangeService } from './changing-usage/usage-change.service.js';
import { UsageWriteService } from './changing-usage/usage-write.service.js';
import { DatabaseLoginService } from './database-logins/database-login.service.js';
import { LoginRightsRepository } from './database-logins/login-rights.repository.js';
import {
  FailureReporter,
  type ReportFailure,
} from './failures/failure-reporter.service.js';
import { LocalProfileService } from './local-profile/local-profile.service.js';
import { ProfileFileClient } from './local-profile/profile-file.client.js';
import { GrantedReadService } from './reading-usage/granted-read.service.js';
import { UsageFiguresService } from './reading-usage/usage-figures.service.js';
import { UsageReadingService } from './reading-usage/usage-reading.service.js';
import { AdminOperationsService } from './requests/admin-operations.service.js';
import { RequestGateService } from './requests/request-gate.service.js';

/** What local setup and API startup use before any grant or Usage login exists. */
export function createAdminLoginServices() {
  return {
    logins: new DatabaseLoginService(new LoginRightsRepository()),
    profiles: new LocalProfileService(new ProfileFileClient()),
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
  const usage = createAdministrationServices();
  const failures = new FailureReporter(reportFailure);
  const clock = new DatabaseClockRepository();
  const access = new AccessService(
    { environment, grants },
    now,
    failures,
    clock,
  );
  const audit = new AuditRepository(db, environment);
  const lookup = new AccountLookupService(db);
  const permissions = new PermissionService(access, audit, lookup);
  const disclosures = new DisclosureReleaseService(audit, access, now);
  const changes = new UsageChangeService(
    new ChangeAdmissionService(permissions, audit, access),
    new UsageWriteService(usageDb, usage, access, clock),
    access,
    failures,
  );
  return new AdminOperationsService(
    new RequestGateService(failures),
    new AccountsService(access, permissions, lookup, disclosures),
    new UsageReadingService(
      permissions,
      new GrantedReadService(usageDb, access),
      new UsageFiguresService(usageDb, usage),
      disclosures,
    ),
    new SpendingControlService(changes, usage),
  );
}
