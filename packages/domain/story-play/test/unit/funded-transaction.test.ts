import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { StoryCreationRefused } from '@offscreen/stories';
import { financeTransaction } from '@offscreen/usage/composition';
import {
  runFundedAdmission,
  runPreparedLaunchTransaction,
} from '../../src/commands/transaction.js';
import { AdmissionRefused } from '../../src/commands/refusals.js';
import { PublicationRefusal } from '../../src/publication/prepare.js';

interface Fault {
  readonly on: string;
  readonly code: string;
}

function dbWith(fault?: Fault) {
  return scriptedDatabase(({ text }) => {
    if (
      fault !== undefined &&
      (fault.on === 'commit' ? text === 'commit' : text.includes(fault.on))
    ) {
      return Object.assign(new Error('database fault'), {
        code: fault.code,
        severity: 'ERROR',
      });
    }
    return text.includes('current_setting') ? [{ previous: '0' }] : [];
  }).db;
}

const fundedWith = (body: () => Promise<string>, fault?: Fault) =>
  runFundedAdmission(dbWith(fault), financeTransaction, body);
const throws = (error: Error) => fundedWith(() => Promise.reject(error));

test('Commands: a funded admission returns the body value, or an unknown commit when COMMIT is not acknowledged', async () => {
  assert.equal(await fundedWith(() => Promise.resolve('v')), 'v');
  assert.deepEqual(
    await fundedWith(() => Promise.resolve('v'), {
      on: 'commit',
      code: '08006',
    }),
    { status: 'commitUnknown' },
  );
});

test('Commands: a busy finance lock refuses the admission as busy', async () => {
  assert.deepEqual(
    await fundedWith(() => Promise.resolve('v'), {
      on: 'pg_advisory_xact_lock',
      code: '55P03',
    }),
    { status: 'refused', code: 'busy' },
  );
});

test('Commands: a thrown admission, story-creation or stale-selection refusal is a refusal, and any other failure propagates', async () => {
  assert.deepEqual(await throws(new AdmissionRefused('retry_not_eligible')), {
    status: 'refused',
    code: 'retry_not_eligible',
  });
  assert.deepEqual(
    await throws(new StoryCreationRefused({ kind: 'copy-first' })),
    { status: 'refused', code: 'copy_first' },
  );
  const defect = new Error('defect');
  await assert.rejects(() => throws(defect), defect);
});

test('Commands: a prepared launch refuses by throw, and a failure after its body is an unknown commit', async () => {
  const db = dbWith();
  assert.equal(
    await runPreparedLaunchTransaction(db, () => Promise.resolve('ok')),
    'ok',
  );
  assert.deepEqual(
    await runPreparedLaunchTransaction(db, () =>
      Promise.reject(new AdmissionRefused('not_available')),
    ),
    { status: 'refused', code: 'not_available' },
  );
  assert.deepEqual(
    await runPreparedLaunchTransaction(db, () =>
      Promise.reject(new PublicationRefusal('selection-stale')),
    ),
    { status: 'refused', code: 'selection_stale' },
  );
  await assert.rejects(
    () =>
      runPreparedLaunchTransaction(db, () =>
        Promise.reject(new PublicationRefusal('corrupt')),
      ),
    PublicationRefusal,
  );
  assert.deepEqual(
    await runPreparedLaunchTransaction(
      dbWith({ on: 'commit', code: '08006' }),
      () => Promise.resolve(1),
    ),
    { status: 'commitUnknown' },
  );
});
