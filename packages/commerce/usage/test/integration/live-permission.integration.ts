// LIVE-AUTH-01 permission association and consumption (disposable PostgreSQL).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Database } from '@offscreen/db';
import { financeTransaction } from '../../src/composition/finance.js';
import { checkLivePermissionAdmission } from '../../src/live-permission.js';
import { openOperation, type CurrentAdmission } from '../../src/operations.js';
import { liveSpendingAuthorityReady } from '../../src/live-admission.js';
import { livePermissionAssociationOf } from '../../src/schemas.js';
import {
  admissionFor,
  createAuthority,
  createAuthoritySchema,
  setupWorld,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  provision,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

let admin: FixtureAdmin;

before(async () => {
  admin = await connectAdmin();
});
after(async () => {
  await admin?.close();
});

const PERMISSION_ID = '00000000-0000-4000-8000-000000000077';
const PERMISSION_DIGEST =
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const MISSION_KEY = 'mission-root';

async function devEnv(t: {
  after(fn: () => unknown): void;
}): Promise<{ p: Profile; op: Database['db'] }> {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  return { p, op: p.open(FX_OPERATOR, 'fx-op', 3).db };
}

test('live spending authority is ready after LIVE-ACTIVATE-01 fence retirement', () => {
  assert.equal(liveSpendingAuthorityReady(), true);
});

test('scripted open rejects a forbidden permission association', async (t) => {
  const { p, op } = await devEnv(t);
  const world = await setupWorld(p, op, {
    platformLifetime: '1000000',
    accountLifetime: '500000',
  });
  const authority = createAuthority();
  const original = authority.checkCurrentAdmission.bind(authority);
  authority.checkCurrentAdmission = async (tx, admission, binding) => {
    const result = await original(tx, admission, binding);
    if (!result.ok) return result;
    const base = result.current as CurrentAdmission;
    const association = livePermissionAssociationOf(admission);
    const current: CurrentAdmission = {
      ...base,
      ...(association === undefined
        ? {}
        : { livePermissionAssociation: association }),
    };
    return { ok: true, current };
  };
  const admission = admissionFor(world, 'task-live-forbidden', '1000', {
    purpose: 'initialization',
    livePermissionId: PERMISSION_ID,
    livePermissionDigest: PERMISSION_DIGEST,
    liveMissionKey: MISSION_KEY,
  });
  const opened = await openOperation(op, authority, admission);
  assert.deepEqual(opened, {
    status: 'denied',
    reason: 'live_permission_association_forbidden',
  });
});

test('opening reuse refuses before initialization is financially cleared', async (t) => {
  const { p, op } = await devEnv(t);
  const world = await setupWorld(p, op, {
    platformLifetime: '1000000',
    accountLifetime: '500000',
  });
  const association = {
    livePermissionId: PERMISSION_ID,
    livePermissionDigest: PERMISSION_DIGEST,
    liveMissionKey: MISSION_KEY,
  };
  const result = await financeTransaction(op, async (tx, fin) =>
    checkLivePermissionAdmission(
      tx,
      fin,
      admissionFor(world, 'opening-task', '1000', {
        purpose: 'opening',
        ...association,
      }),
      { transport: 'live', livePermissionAssociation: association },
    ),
  );
  assert.equal(result.status, 'committed');
  if (result.status !== 'committed') throw new Error('expected commit');
  assert.equal(result.value, 'live_permission_opening_unavailable');
});