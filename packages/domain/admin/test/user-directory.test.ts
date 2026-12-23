import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UserDirectoryService } from '@offscreen/authn';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createAdministrationServices } from '@offscreen/usage/administration';
import { AccessRepository } from '../src/access/access.repository.js';
import { AccessService } from '../src/access/access.service.js';
import type { AdminCaller } from '../src/access/admin-result.types.js';
import { FailureLog } from '../src/failures/failure-log.client.js';
import { StepFailed } from '../src/failures/failures.errors.js';
import { AccountReadingService } from '../src/reading/account-reading.service.js';
import type { AdminAction, AdminGrant } from '../src/schemas/index.js';
import { UsageClient } from '../src/usage/usage.client.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';

const grant = (
  action: AdminAction,
  resourceUserId: string | null,
): AdminGrant => ({
  designationId: ID,
  actorUserId: 'staff',
  action,
  resourceUserId,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: '2026-12-09T10:00:00.000Z',
});

const caller: AdminCaller = {
  actorId: 'staff',
  recheckSession: () => Promise.reject(new Error('not reached')),
};

/** A directory whose reads fail, so what a service asked and how it names the failure both show. */
function failingDirectory() {
  const asked: unknown[] = [];
  const fail = (request: unknown) => {
    asked.push(request);
    return Promise.reject(new Error('directory down'));
  };
  const users: Pick<UserDirectoryService, 'readSummary' | 'readSummaries'> = {
    readSummary: fail,
    readSummaries: fail,
  };
  return { asked, users };
}

test('AD-31 the services ask the user directory, and its failure is the account-lookup step', async () => {
  const { db } = scriptedDatabase([]);
  const { asked, users } = failingDirectory();
  const records = new AccessRepository(db, db, ENVIRONMENT);
  const access = new AccessService(
    {
      environment: ENVIRONMENT,
      grants: [
        grant('control.enter', null),
        grant('account.summary.read', 'player'),
        grant('account.usage.read', 'player'),
      ],
    },
    () => new Date('2026-12-08T10:00:00.000Z'),
    new FailureLog(() => undefined),
    records,
    users,
  );
  const reading = new AccountReadingService(
    access,
    records,
    new UsageClient(db, createAdministrationServices()),
    users,
  );
  const atLookup = (error: unknown) =>
    error instanceof StepFailed && error.step === 'account-lookup';

  await assert.rejects(
    access.checkExistingTarget(caller, 'account.usage.read', 'player'),
    atLookup,
  );
  await assert.rejects(reading.readAccount(caller, 'player'), atLookup);
  await assert.rejects(reading.listAccounts(caller), atLookup);

  assert.deepEqual(asked, ['player', 'player', ['player']]);
});
