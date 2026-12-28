import assert from 'node:assert/strict';
import { test } from 'vitest';
import { adminStack } from '../../test/fixtures/admin-stack.js';
import {
  allOn,
  code,
  COMMAND_ID,
  enter,
  ENVIRONMENT,
  grant,
  ID,
  LATER,
  NOW,
} from '../../test/fixtures/operator.js';
import { StepFailed } from '../failures/failures.errors.js';
import { AccessRepository } from './access.repository.js';
import { AccessService } from './access.service.js';
import type { AdminCaller } from './admin-result.types.js';

const change = (targetUserId: string | null) => ({
  action:
    targetUserId === null
      ? ('platform.freeze.set' as const)
      : ('account.allowance.set' as const),
  targetUserId,
  commandId: COMMAND_ID,
});

test('AD-5 AD-9 a grant on one user or action gives nothing on another', async () => {
  const stack = adminStack({
    grants: [
      enter,
      grant('account.summary.read', 'staff'),
      grant('account.usage.read', 'player'),
    ],
  });
  const { access, caller, events, audit } = stack;
  assert.equal(
    code(await access.checkTarget(caller, 'account.summary.read', 'player')),
    'not_available',
  );
  assert.equal(
    code(await access.checkTarget(caller, 'account.usage.read', 'staff')),
    'not_available',
  );
  assert.equal(
    code(await access.admitChange(caller, change('player'))),
    'not_available',
  );
  // Only denial rows: no user was looked up and no row names one.
  assert.deepEqual(events, ['audit', 'audit', 'audit']);
  for (const [row] of audit) {
    assert.ok(row);
    assert.equal(row.outcome, 'denied');
    assert.equal(row.subjectUserId, null);
  }
  assert.deepEqual(
    audit.map(([row]) => row?.action),
    ['account.summary.read', 'account.usage.read', 'account.allowance.set'],
  );
});

test('AD-36 without Control nothing is read or audited', async () => {
  const stack = adminStack({
    grants: [...allOn('player'), grant('platform.freeze.set', null)],
  });
  const { access, caller, events } = stack;
  assert.equal(
    code(await access.checkTarget(caller, 'account.usage.read', 'player')),
    'forbidden',
  );
  assert.equal(
    code(await access.admitChange(caller, change('player'))),
    'forbidden',
  );
  assert.equal(
    code(await access.admitChange(caller, change(null))),
    'forbidden',
  );
  assert.equal(
    code(access.checkUntargeted(caller, 'platform.freeze.set')),
    'forbidden',
  );
  assert.deepEqual(events, []);
});

test('AD-9 a refused grant without a target is not_available', () => {
  const stack = adminStack({ grants: [enter] });
  assert.equal(
    code(stack.access.checkUntargeted(stack.caller, 'account.usage.read')),
    'not_available',
  );
  assert.deepEqual(stack.events, []);
});

test('AD-6 AD-21 a lapsed grant is not found and an every-account grant is', () => {
  const lapsed = grant('account.usage.read', 'player', {
    expiresAt: NOW.toISOString(),
  });
  const every = grant('account.allowance.set', null);
  const { access } = adminStack({ grants: [enter, lapsed, every] });
  assert.equal(
    access.findGrant('staff', {
      action: 'account.usage.read',
      resourceUserId: 'player',
    }),
    undefined,
  );
  assert.deepEqual(
    access.findGrant('staff', {
      action: 'account.allowance.set',
      resourceUserId: 'player',
    }),
    every,
  );
  assert.deepEqual(access.listUnexpiredGrants('staff'), [enter, every]);
});

test('AD-42 the environment and the observed time are the designation’s and the clock’s', () => {
  const { access } = adminStack();
  assert.equal(access.environment, ENVIRONMENT);
  assert.equal(access.observedAt(), '2026-12-08T10:00:00.000Z');
});

test('AD-20 grants of another environment are refused when the service is created', () => {
  const stack = adminStack();
  const grants = [{ ...enter, environment: 'offscreen-ffffffffffffffff' }];
  assert.throws(
    () =>
      new AccessService(
        { environment: ENVIRONMENT, grants },
        () => NOW,
        stack.log,
        new AccessRepository(stack.usage.db, stack.usage.db, ENVIRONMENT),
        stack.users,
      ),
    /another environment/,
  );
});

test('AD-9 AD-23 a granted user who does not exist is refused like an ungranted one', async () => {
  const stack = adminStack({ grants: [enter, ...allOn('gone')] });
  assert.deepEqual(
    await stack.access.checkExistingTarget(
      stack.caller,
      'account.usage.read',
      'gone',
    ),
    { ok: false, code: 'not_available' },
  );
  assert.deepEqual(stack.queried, [['gone']]);
  assert.deepEqual(
    stack.audit.map(([row]) => [row?.outcome, row?.subjectUserId]),
    [['denied', null]],
  );
});

test('AD-22 AD-25 a change is admitted only after its audit row, then the session is asked again', async () => {
  const stack = adminStack();
  const admitted = await stack.access.admitChange(
    stack.caller,
    change('player'),
  );
  assert.ok(admitted.ok);
  assert.deepEqual(stack.events, ['authn', 'audit', 'session']);
  assert.deepEqual(admitted.permissions, [
    { action: 'control.enter', resourceUserId: null },
    { action: 'account.allowance.set', resourceUserId: 'player' },
  ]);
  const row = stack.audit[0]?.[0];
  assert.deepEqual(
    [row?.outcome, row?.actorUserId, row?.subjectUserId, row?.correlationId],
    ['mutation-authorized', 'staff', 'player', COMMAND_ID],
  );
});

test('AD-22 a failed audit admits no change', async () => {
  const stack = adminStack({ auditFails: true });
  await assert.rejects(
    stack.access.admitChange(stack.caller, change('player')),
    (error) => error instanceof StepFailed && error.step === 'audit',
  );
  assert.deepEqual(stack.events, ['authn']);
});

test('AD-16 a platform change needs its own grant and reads no user', async () => {
  const stack = adminStack({
    grants: [enter, grant('platform.freeze.set', null)],
  });
  assert.ok((await stack.access.admitChange(stack.caller, change(null))).ok);
  assert.deepEqual(stack.queried, []);
  assert.equal(stack.audit[0]?.[0]?.coverage, 'platform');
});

test('AD-21 a session that ended or changed releases nothing and admits nothing', async () => {
  for (const [session, expected] of [
    ['changed', 'web_owner_changed'],
    ['unauthenticated', 'unauthenticated'],
    ['unavailable', 'unavailable'],
  ] as const) {
    const read = adminStack({ sessions: [session] });
    assert.deepEqual(
      await read.access.releaseUnaudited(read.caller, [], 'secret'),
      { ok: false, code: expected },
    );
    const write = adminStack({ sessions: [session] });
    assert.deepEqual(
      await write.access.admitChange(write.caller, change('player')),
      { ok: false, code: expected },
    );
  }
});

test('AD-21 AD-31 an unavailable session is reported as its step, the others are not', async () => {
  for (const [session, reports] of [
    ['changed', []],
    ['unauthenticated', []],
    ['unavailable', ['session-check unknown']],
  ] as const) {
    const stack = adminStack({ sessions: [session] });
    await stack.access.releaseUnaudited(stack.caller, [], 'x');
    assert.deepEqual(stack.failures, reports);
  }
});

test('AD-26 AD-72 Fail closed: a session recheck that throws refuses as unavailable, reports only the step, and releases nothing', async () => {
  const stack = adminStack();
  const throwing: AdminCaller = {
    actorId: 'staff',
    // As db throws it: NO_CONNECTION over the reason.
    recheckSession: () =>
      Promise.reject(
        Object.assign(
          new Error('no database connection', {
            cause: Object.assign(new Error('secret'), { code: 'ECONNREFUSED' }),
          }),
          { code: 'NO_CONNECTION' },
        ),
      ),
  };
  assert.deepEqual(
    await stack.access.releaseUnaudited(throwing, [], 'secret'),
    { ok: false, code: 'unavailable' },
  );
  assert.deepEqual(stack.failures, ['session-check ECONNREFUSED']);
});

test('AD-21 the shell and every named grant are rechecked before a release', async () => {
  const used = {
    action: 'account.usage.read' as const,
    resourceUserId: 'player',
  };
  const stack = adminStack({ grants: [enter] });
  assert.deepEqual(
    await stack.access.releaseUnaudited(stack.caller, [used], 'x'),
    { ok: false, code: 'not_available' },
  );
  const shellless = adminStack({ grants: allOn('player') });
  assert.deepEqual(
    await shellless.access.releaseUnaudited(shellless.caller, [used], 'x'),
    { ok: false, code: 'forbidden' },
  );
  const held = adminStack();
  assert.deepEqual(
    await held.access.releaseUnaudited(held.caller, [used], 'x'),
    { ok: true, value: 'x' },
  );
});

test('AD-22 a release writes its audit rows before the session is asked', async () => {
  const stack = adminStack();
  const result = await stack.access.releaseAudited(
    stack.caller,
    [
      {
        actorUserId: 'staff',
        action: 'account.usage.read',
        outcome: 'disclosure-authorized',
        coverage: 'subject',
        designationId: ID,
        subjectUserId: 'player',
        correlationId: ID,
      },
    ],
    [],
    'figures',
  );
  assert.deepEqual(result, { ok: true, value: 'figures' });
  assert.deepEqual(stack.events, ['audit', 'session']);
});

test('AD-29 the database clock is asked of both the shell’s and the grant’s expiry', async () => {
  const later = '2026-12-10T10:00:00.000Z';
  const permission = {
    action: 'account.usage.read' as const,
    resourceUserId: 'player',
  };
  const stack = adminStack({
    grants: [
      enter,
      grant('account.usage.read', 'player', { expiresAt: later }),
    ],
  });
  assert.ok(await stack.access.isCurrentAtDatabase('staff', permission));
  assert.deepEqual(stack.usage.statements[0]?.values, [LATER, later]);
});

test('AD-29 without the shell or the grant the database is not asked', async () => {
  const permission = {
    action: 'account.usage.read' as const,
    resourceUserId: 'player',
  };
  for (const grants of [[enter], allOn('player')]) {
    const stack = adminStack({ grants });
    assert.equal(
      await stack.access.isCurrentAtDatabase('staff', permission),
      false,
    );
    assert.deepEqual(stack.usage.statements, []);
  }
});

test('AD-29 a grant expired by the database clock before a read stops it, after it withholds it', async () => {
  const permission = {
    action: 'account.usage.read' as const,
    resourceUserId: 'player',
  };
  for (const [grantCurrent, reads, expected] of [
    [[false], 0, 'not_available'],
    [[true, false], 1, 'not_available'],
    [[true, true], 1, 'ok'],
  ] as const) {
    const stack = adminStack({ ledger: { grantCurrent } });
    let count = 0;
    const result = await stack.access.readWhileGranted(
      stack.caller,
      permission,
      () => Promise.resolve((count += 1)),
    );
    assert.equal(count, reads);
    assert.equal(code(result), expected);
  }
});

test('AD-31 a failed grant check or read is named by its step', async () => {
  const permission = {
    action: 'account.usage.read' as const,
    resourceUserId: 'player',
  };
  const down = adminStack({
    ledger: {
      failing: [{ statement: /clock_timestamp/, error: new Error('down') }],
    },
  });
  await assert.rejects(
    down.access.readWhileGranted(down.caller, permission, () =>
      Promise.resolve(1),
    ),
    (error) => error instanceof StepFailed && error.step === 'grant-check',
  );
  const up = adminStack();
  await assert.rejects(
    up.access.readWhileGranted(up.caller, permission, () =>
      Promise.reject(new Error('read')),
    ),
    (error) => error instanceof StepFailed && error.step === 'usage-read',
  );
});

test('AD-31 the service asks the user directory, and its failure is the account-lookup step', async () => {
  const stack = adminStack({
    authnFails: true,
  });
  await assert.rejects(
    stack.access.checkExistingTarget(
      stack.caller,
      'account.usage.read',
      'player',
    ),
    (error) => error instanceof StepFailed && error.step === 'account-lookup',
  );
  assert.deepEqual(stack.queried, [['player']]);
});
