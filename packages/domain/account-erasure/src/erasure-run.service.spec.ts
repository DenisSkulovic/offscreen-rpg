import assert from 'node:assert/strict';
import { scriptedDatabase } from '@offscreen/db/testing';
import { test } from 'vitest';
import {
  owners,
  type Options,
  type StepName,
} from '../test/fixtures/owners.js';
import { AccountContentService } from './content/account-content.service.js';
import { ErasureRunService } from './erasure-run.service.js';

const { db } = scriptedDatabase();

interface World extends Options {
  readonly due?: readonly string[];
  readonly late?: number;
  readonly refused?: boolean;
  readonly clock?: () => number;
}

function world(options: World = {}) {
  const fakes = owners(options);
  const due = [...(options.due ?? [])];
  const forgotten: string[] = [];
  const records: unknown[] = [];
  let claims = 0;
  const accounts = {
    claimDue: async () => {
      claims += 1;
      return await Promise.resolve(due.shift());
    },
    forget: async (userId: string) => {
      fakes.calls.push(`forget ${userId}`);
      if (options.refused === true) {
        return await Promise.resolve('refused' as const);
      }
      forgotten.push(userId);
      return 'forgotten' as const;
    },
    readOverdue: async () => {
      fakes.calls.push('read-overdue');
      const count = options.late ?? 0;
      return await Promise.resolve({
        count,
        oldestAgeSeconds: count === 0 ? 0 : 99,
      });
    },
  };
  const content = new AccountContentService(
    db,
    fakes.members,
    fakes.storyErasure,
    fakes.collections,
    fakes.ownCollections,
    fakes.profiles,
  );
  const run = new ErasureRunService(
    accounts,
    content,
    {
      error: (fields: unknown, message?: string) => {
        records.push([message, fields]);
      },
    },
    options.clock ?? (() => 0),
  );
  return {
    run,
    accounts,
    fakes,
    due,
    forgotten,
    records,
    claims: () => claims,
  };
}

const none = { count: 0, oldestAgeSeconds: 0 };

test('AE-1 AE-2 AE-11 each due account is erased, its details last, until none is due', async () => {
  const w = world({ due: ['ada', 'bo'] });
  assert.deepEqual(await w.run.eraseDueAccounts(), {
    erased: 2,
    unfinished: 0,
    overdue: none,
  });
  assert.deepEqual(w.forgotten, ['ada', 'bo']);
  assert.equal(
    w.fakes.calls.indexOf('forget ada') >
      w.fakes.calls.indexOf('erase-profiles ada'),
    true,
  );
  assert.equal(w.fakes.calls.at(-1), 'read-overdue');
  assert.deepEqual(w.records, []);
});

const steps: readonly [StepName, string][] = [
  ['list-stories', 'stories'],
  ['leave-story', 'stories'],
  ['erase-story', 'stories'],
  ['leave-collections', 'shared-collections'],
  ['erase-collections', 'own-collections'],
  ['erase-profiles', 'profiles'],
];
const order = steps.map(([name]) => name);

for (const [failing, step] of steps) {
  test(`AE-6 AE-12 when ${failing} fails, no later step runs, the details stay and the next account has its turn`, async () => {
    const w = world({
      due: ['ada', 'bo'],
      stories: { ada: ['s1'] },
      sole: ['s1'],
      throws: failing,
    });
    // Only ada has a story, so the three story steps fail for her alone.
    const alone = order.indexOf(failing) < 3 && failing !== 'list-stories';
    const report = await w.run.eraseDueAccounts();
    assert.deepEqual(
      [report.erased, report.unfinished],
      alone ? [1, 1] : [0, 2],
    );
    assert.deepEqual(w.forgotten, alone ? ['bo'] : []);
    const ofAda = w.fakes.calls.slice(
      0,
      w.fakes.calls.findIndex((call) => call.includes(' bo')),
    );
    assert.ok(ofAda.at(-1)?.startsWith(failing), ofAda.join(', '));
    assert.equal(w.claims(), 3);
    assert.deepEqual(w.records[0], [
      'account erasure step failed',
      { step, failure: 'failed' },
    ]);
    assert.ok(!/ada|s1|secret/.test(JSON.stringify(w.records)));
  });
}

test('AE-6 a collection that is still in use ends the turn', async () => {
  const w = world({ due: ['ada'] });
  w.fakes.ownCollections.eraseOwnCollections = async () =>
    await Promise.resolve({ kind: 'in_use', erased: 0, more: false });
  assert.equal((await w.run.eraseDueAccounts()).unfinished, 1);
  assert.deepEqual(w.forgotten, []);
  assert.deepEqual(w.records, [
    [
      'account erasure step failed',
      { step: 'own-collections', failure: 'in_use' },
    ],
  ]);
});

test('AE-6 details that are refused or cannot be forgotten leave the account unfinished', async () => {
  const refused = world({ due: ['ada'], refused: true });
  assert.equal((await refused.run.eraseDueAccounts()).unfinished, 1);
  assert.deepEqual(refused.records, [
    ['account erasure step failed', { step: 'details', failure: 'refused' }],
  ]);
  const failing = world({ due: ['ada', 'bo'] });
  failing.accounts.forget = async () => await Promise.reject(new Error('ada'));
  assert.equal((await failing.run.eraseDueAccounts()).unfinished, 2);
  assert.deepEqual(failing.records[0], [
    'account erasure step failed',
    { step: 'details', failure: 'failed' },
  ]);
});

test('AE-8 the run rejects with the store’s error when the next or the late accounts cannot be read', async () => {
  for (const broken of ['claimDue', 'readOverdue'] as const) {
    const w = world();
    const error = new Error(broken);
    w.accounts[broken] = async () => await Promise.reject(error);
    await assert.rejects(w.run.eraseDueAccounts(), error);
  }
});

test('AE-9 a run claims no 21st account', async () => {
  const w = world({
    due: Array.from({ length: 25 }, (_, i) => `u${String(i)}`),
  });
  assert.equal((await w.run.eraseDueAccounts()).erased, 20);
  assert.equal(w.claims(), 20);
  assert.equal(w.due.length, 5);
});

test('AE-10 after 10 minutes no account is claimed', async () => {
  let now = 0;
  const w = world({ due: ['ada', 'bo'], clock: () => now });
  const forget = w.accounts.forget;
  w.accounts.forget = async (userId) => {
    now = 10 * 60_000;
    return await forget(userId);
  };
  await w.run.eraseDueAccounts();
  assert.deepEqual([w.claims(), w.due], [1, ['bo']]);
});

test('AE-11 AE-15 late accounts are answered and written as one record with their number and age', async () => {
  const w = world({ late: 3 });
  assert.deepEqual(await w.run.eraseDueAccounts(), {
    erased: 0,
    unfinished: 0,
    overdue: { count: 3, oldestAgeSeconds: 99 },
  });
  assert.deepEqual(w.records, [
    ['account erasure is late', { count: 3, oldestAgeSeconds: 99 }],
  ]);
});
