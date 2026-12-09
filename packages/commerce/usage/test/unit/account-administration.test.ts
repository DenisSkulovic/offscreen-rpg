// Offline: the real pinned Drizzle executor runs over a scripted `pg` client, so these
// tests see the exact SQL sent. Privileges themselves are proven only natively.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  createAccountAdministration,
  type AdministrationGrant,
} from '../../src/account-administration.js';
import { executeAdminCommand } from '../../src/admin.js';
import { policyDigest } from '../../src/budgets.js';
import { canonicalDigest, type MoneyRule } from '../../src/schemas.js';
import { grantedColumns } from '../fixtures/grant-file.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const NOW = '2026-12-08T10:00:00.000000Z';
const LATER = '2026-12-15T10:00:00.000Z';
const ACTOR = 'actor-user';
const TARGET = 'target-user';
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ACCOUNT = uuid(1);
const LANE = uuid(2);
const COMMAND = uuid(3);
const AUDIT = uuid(4);
const DESIGNATION = uuid(5);

const grant = (
  action: AdministrationGrant['action'],
  over: Partial<AdministrationGrant> = {},
): AdministrationGrant => ({
  designationId: DESIGNATION,
  actorUserId: ACTOR,
  action,
  resourceUserId: action === 'control.enter' ? null : TARGET,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: LATER,
  ...over,
});
const ALL_GRANTS = [
  grant('control.enter'),
  grant('account.usage.read'),
  grant('account.allowance.set'),
];

const OTHER_RULE: MoneyRule = {
  key: 'z-selected',
  limitMicrousd: '7',
  selector: {
    capability: 'chat',
    routeId: 'r',
    providerId: 'p',
    modelId: 'm',
    purpose: 'u',
  },
  window: { kind: 'lifetime' },
};
const ACCOUNT_LIFE: MoneyRule = {
  key: 'a-life',
  limitMicrousd: '500',
  window: { kind: 'lifetime' },
};

interface World {
  accounts: string[];
  lanes: string[];
  rules: MoneyRule[] | undefined;
  platformRules?: MoneyRule[];
  digest?: string;
  receipt?: unknown[] | undefined;
}

interface Statement {
  readonly text: string;
  readonly params: readonly unknown[];
}

function scripted(world: World) {
  const sent: Statement[] = [];
  const answer = (text: string, params: unknown[]): unknown[] => {
    if (/clock_timestamp/.test(text)) {
      return [{ now: NOW }];
    }
    if (/::timestamptz > /.test(text)) {
      const [later, earlier] = params as string[];
      return [{ ok: Date.parse(later!) > Date.parse(earlier!) }];
    }
    if (/to_char/.test(text)) {
      return [{ iso: NOW }];
    }
    if (/^select .* from "usage_account"/.test(text)) {
      return world.accounts.map((id) => [id, false, '4']);
    }
    // The generic operator path reads the whole lane row; Admin reads five columns.
    if (/^select .*"issuer".* from "usage_lane"/.test(text)) {
      return world.lanes.map((id) => [
        id,
        'issuer',
        'namespace',
        'scripted',
        'disabled',
        '3',
        '1',
        [],
        NOW,
      ]);
    }
    if (/^select .* from "usage_lane"/.test(text)) {
      return world.lanes.map((id) => [id, 'live', 'disabled', '3', '1']);
    }
    if (/^select .* from "usage_policy_revision"/.test(text)) {
      const [, kind, key] = params as string[];
      const rules = kind === 'account' ? world.rules : world.platformRules;
      if (rules === undefined) {
        return [];
      }
      const digest =
        world.digest ??
        policyDigest(kind as 'account' | 'platform', key!, 2n, rules);
      return [['2', rules, digest]];
    }
    if (/^select .* from "usage_admin_action"/.test(text)) {
      return world.receipt === undefined ? [] : [world.receipt];
    }
    if (/max\(b\.hold_lane_revision\)/.test(text)) {
      return [{ unresolved: false, unacked: true, max_hold: '2' }];
    }
    if (/as held/.test(text)) {
      return [{ settled: '30', held: '600' }];
    }
    return [];
  };
  const client = {
    async query(config: string | { text: string }, params: unknown[] = []) {
      const text = typeof config === 'string' ? config : config.text;
      sent.push({ text, params });
      return {
        command: text.split(' ')[0]!.toUpperCase(),
        rows: answer(text, params),
      };
    },
  };
  const db = drizzle(client as never);
  const administration = (grants = ALL_GRANTS) =>
    createAccountAdministration(db, { environment: ENVIRONMENT, grants });
  return { db, sent, administration };
}

const world = (over: Partial<World> = {}): World => ({
  accounts: [ACCOUNT],
  lanes: [LANE],
  rules: [ACCOUNT_LIFE, OTHER_RULE],
  ...over,
});

/** The request shape before lane binding: only replays an existing v1 receipt. */
const v1Request = {
  actorId: ACTOR,
  targetUserId: TARGET,
  accountId: ACCOUNT,
  commandId: COMMAND,
  expectedRevision: '2',
  limitMicrousd: '0',
  reason: 'local development',
  auditId: AUDIT,
};
const request = { ...v1Request, laneId: LANE };

const writes = (sent: readonly Statement[]) =>
  sent.filter((s) => /^\s*insert into/.test(s.text));

const insertColumns = (text: string) =>
  /\(([^)]*)\)\s*values/
    .exec(text)![1]!
    .split(',')
    .map((c) => c.trim().replaceAll('"', ''));

test('publication names exactly the granted columns: no reference columns, no RETURNING', async () => {
  const s = scripted(world());
  const result = await s.administration().setAccountAllowance(request);
  assert.deepEqual(result, {
    status: 'applied',
    actionId: COMMAND,
    resultRevision: '3',
  });
  const [policy, receipt, ...rest] = writes(s.sent);
  assert.equal(rest.length, 0);
  const allowed = grantedColumns('INSERT');
  assert.deepEqual(
    insertColumns(policy!.text),
    allowed.get('usage_policy_revision'),
  );
  assert.equal(insertColumns(policy!.text).length, 9);
  assert.deepEqual(
    insertColumns(receipt!.text),
    allowed.get('usage_admin_action'),
  );
  assert.equal(insertColumns(receipt!.text).length, 14);
  for (const { text } of [policy!, receipt!]) {
    assert.doesNotMatch(text, /returning|on conflict|attempt_id|incident_id/i);
    assert.doesNotMatch(text, /\bdefault\b/i);
  }
  assert.equal(s.sent.at(-1)!.text, 'commit');
});

test('the SELECT grants are exactly the columns the two operations read', async () => {
  // A day window and a full selector make the projection touch every column it can.
  const read = scripted(
    world({
      platformRules: [
        {
          key: 'day',
          limitMicrousd: '1',
          window: { kind: 'local_day', zone: 'Europe/Vilnius' },
        },
      ],
    }),
  );
  await read.administration().readAccountUsage({
    actorId: ACTOR,
    targetUserId: TARGET,
  });
  const write = scripted(world());
  await write.administration().setAccountAllowance(request);

  const aliases: Record<string, string> = {
    o: 'usage_operation',
    a: 'usage_attempt',
    b: 'usage_observation',
    x: 'usage_admin_action',
  };
  const used = new Map<string, Set<string>>();
  const use = (table: string, column: string) =>
    used.set(table, (used.get(table) ?? new Set()).add(column));
  for (const { text } of [...read.sent, ...write.sent]) {
    if (/^\s*insert/.test(text)) {
      continue;
    }
    const builder = /^select (.*?) from "(usage_\w+)"/.exec(text);
    for (const column of builder?.[1]!.matchAll(/"(\w+)"/g) ?? []) {
      use(builder![2]!, column[1]!);
    }
    for (const m of text.matchAll(/"(usage_\w+)"\."(\w+)"/g)) {
      use(m[1]!, m[2]!);
    }
    for (const m of text.matchAll(/\b([oabx])\.([a-z_]{2,})\b/g)) {
      use(aliases[m[1]!]!, m[2]!);
    }
    assert.doesNotMatch(text, /\bfor (share|update)\b|select \*/i);
  }
  const sorted = (map: Map<string, Iterable<string>>) =>
    Object.fromEntries(
      [...map].sort().map(([table, columns]) => [table, [...columns].sort()]),
    );
  assert.deepEqual(sorted(used), sorted(grantedColumns('SELECT')));
});

test('the generic operator publication keeps its receipt: no account id, empty evidence', async () => {
  const s = scripted(world());
  const result = await executeAdminCommand(
    s.db,
    { authorize: async () => ({ ok: true }) },
    {
      kind: 'publish_policy',
      commandId: COMMAND,
      operatorId: 'operator-1',
      reason: 'fixture',
      evidenceDigest: 'a'.repeat(64),
      laneId: LANE,
      scopeKind: 'platform',
      scopeKey: 'platform',
      expectedRevision: '0',
      rules: [
        ACCOUNT_LIFE,
        {
          key: 'day',
          limitMicrousd: '1',
          window: { kind: 'local_day', zone: 'Europe/Vilnius' },
        },
      ],
    },
  );
  assert.equal(result.status, 'applied', JSON.stringify(result));
  const receipt = writes(s.sent)[1]!;
  assert.equal(insertColumns(receipt.text).length, 14);
  assert.equal(receipt.params[3], null);
  assert.equal(receipt.params[10], '{}');
});

test('the cap is replaced or appended; every other rule keeps its place', async () => {
  const published = async (rules: MoneyRule[]) => {
    const s = scripted(world({ rules }));
    await s.administration().setAccountAllowance(request);
    return JSON.parse(writes(s.sent)[0]!.params[4] as string) as MoneyRule[];
  };
  const allowance: MoneyRule = {
    key: 'sponsored-lifetime',
    limitMicrousd: '0',
    window: { kind: 'lifetime' },
  };
  assert.deepEqual(await published([ACCOUNT_LIFE, OTHER_RULE]), [
    ACCOUNT_LIFE,
    OTHER_RULE,
    allowance,
  ]);
  assert.deepEqual(
    await published([{ ...allowance, limitMicrousd: '9' }, ACCOUNT_LIFE]),
    [allowance, ACCOUNT_LIFE],
  );
});

test('refusals write nothing', async () => {
  const full = Array.from({ length: 20 }, (_, n) => ({
    ...ACCOUNT_LIFE,
    key: `rule-${n}`,
  }));
  const sponsored = { ...ACCOUNT_LIFE, key: 'sponsored-lifetime' };
  const cases: Array<[Partial<World>, Partial<typeof request>, string]> = [
    [{ accounts: [] }, {}, 'account_missing'],
    [{ accounts: [ACCOUNT, uuid(9)] }, {}, 'account_ambiguous'],
    [{}, { accountId: uuid(9) }, 'account_mismatch'],
    [{ lanes: [] }, {}, 'lane_missing'],
    [{ lanes: [LANE, uuid(9)] }, {}, 'lane_ambiguous'],
    [{ lanes: [uuid(9)] }, {}, 'lane_mismatch'],
    [{ digest: 'f'.repeat(64) }, {}, 'policy_integrity'],
    [{}, { expectedRevision: '1' }, 'revision_mismatch'],
    [
      { rules: [{ ...sponsored, selector: {} }] },
      {},
      'allowance_rule_incompatible',
    ],
    [{ rules: full }, {}, 'rule_limit_reached'],
    [{}, { limitMicrousd: '9223372036854775808' }, 'invalid_input'],
    [{}, { limitMicrousd: '1.5' }, 'invalid_input'],
    [{}, { reason: '   ' }, 'invalid_input'],
  ];
  for (const [over, change, reason] of cases) {
    const s = scripted(world(over));
    const result = await s
      .administration()
      .setAccountAllowance({ ...request, ...change });
    assert.deepEqual(result, { status: 'denied', reason }, reason);
    assert.equal(writes(s.sent).length, 0, reason);
  }
});

test('both grants are needed, expiry equality denies, and nothing is looked up', async () => {
  const sets = [
    [grant('account.allowance.set'), grant('account.usage.read')],
    [grant('control.enter')],
    [grant('control.enter'), grant('account.summary.read')],
    [
      grant('control.enter'),
      grant('account.allowance.set', { resourceUserId: 'someone-else' }),
    ],
    [grant('control.enter', { expiresAt: NOW }), ...ALL_GRANTS.slice(1)],
    [
      grant('control.enter'),
      grant('account.usage.read', { expiresAt: NOW }),
      grant('account.allowance.set', { expiresAt: NOW }),
    ],
  ];
  const refusal = { status: 'denied', reason: 'not_authorized' };
  for (const grants of sets) {
    const s = scripted(world());
    assert.deepEqual(
      await s.administration(grants).setAccountAllowance(request),
      refusal,
    );
    assert.ok(!s.sent.some((q) => /from "usage_/.test(q.text)));
  }
  const s = scripted(world());
  assert.deepEqual(
    await s
      .administration([grant('control.enter')])
      .readAccountUsage({ actorId: ACTOR, targetUserId: TARGET }),
    refusal,
  );
});

test('a repeated command returns the original receipt, after authorization only', async () => {
  const first = scripted(world());
  await first.administration().setAccountAllowance(request);
  const p = writes(first.sent)[1]!.params;
  // Stored row in the order findReceipt selects it.
  const receipt = [
    p[0],
    'publish_policy',
    p[1],
    p[2],
    p[3],
    p[4],
    p[5],
    p[6],
    p[7],
    p[8],
    p[9],
    JSON.parse(p[10] as string),
  ];

  // Later revision, no lane, a new audit row: still the same historical answer.
  const again = scripted(world({ receipt, lanes: [], rules: [] }));
  assert.deepEqual(
    await again
      .administration()
      .setAccountAllowance({ ...request, auditId: uuid(8) }),
    { status: 'sameCommand', actionId: COMMAND, resultRevision: '3' },
  );
  assert.equal(writes(again.sent).length, 0);

  for (const change of [
    { limitMicrousd: '1' },
    { reason: 'other' },
    { expectedRevision: '3' },
    { laneId: uuid(9) },
  ]) {
    const s = scripted(world({ receipt }));
    assert.deepEqual(
      await s.administration().setAccountAllowance({ ...request, ...change }),
      { status: 'conflict' },
    );
  }
  // The v1 shape cannot replay a v2 receipt.
  const shapeChanged = scripted(world({ receipt }));
  assert.deepEqual(
    await shapeChanged.administration().setAccountAllowance(v1Request),
    { status: 'conflict' },
  );
  const forged = [...receipt];
  forged[11] = {};
  const generic = scripted(world({ receipt: forged }));
  assert.deepEqual(
    await generic.administration().setAccountAllowance(request),
    { status: 'conflict' },
  );
  const expired = scripted(world({ receipt }));
  assert.deepEqual(
    await expired
      .administration([grant('control.enter', { expiresAt: NOW })])
      .setAccountAllowance(request),
    { status: 'denied', reason: 'not_authorized' },
  );
});

test('a historical v1 receipt replays only for the v1 request shape, without a lane', async () => {
  const { auditId, ...intent } = v1Request;
  const requestDigest = canonicalDigest({ version: 1, ...intent });
  const evidence = {
    requestDigest,
    designationId: DESIGNATION,
    auditId,
    environment: ENVIRONMENT,
  };
  // Exactly as the v1 publication stored it.
  const receipt = [
    COMMAND,
    'publish_policy',
    ACTOR,
    LANE,
    ACCOUNT,
    'account',
    ACCOUNT,
    '2',
    '3',
    'c'.repeat(64),
    canonicalDigest({ version: 1, ...evidence }),
    { source: 'local-account-allowance-v1', ...evidence },
  ];
  const legacy = { ...v1Request, auditId: uuid(8) };
  // No lane and a later revision now: replay does not depend on either.
  const s = scripted(world({ receipt, lanes: [], rules: [] }));
  assert.deepEqual(await s.administration().setAccountAllowance(legacy), {
    status: 'sameCommand',
    actionId: COMMAND,
    resultRevision: '3',
  });
  assert.equal(writes(s.sent).length, 0);

  for (const change of [{ laneId: LANE }, { limitMicrousd: '1' }]) {
    const other = scripted(world({ receipt }));
    assert.deepEqual(
      await other
        .administration()
        .setAccountAllowance({ ...legacy, ...change }),
      { status: 'conflict' },
    );
  }
  const unused = scripted(world());
  assert.deepEqual(await unused.administration().setAccountAllowance(legacy), {
    status: 'denied',
    reason: 'lane_binding_required',
  });
  assert.equal(writes(unused.sent).length, 0);
  const expired = scripted(world({ receipt }));
  assert.deepEqual(
    await expired
      .administration([grant('control.enter', { expiresAt: NOW })])
      .setAccountAllowance(legacy),
    { status: 'denied', reason: 'not_authorized' },
  );
});

test('read: one read-only snapshot, timeout first, signed remaining, lane transport', async () => {
  const s = scripted(world({ rules: [ACCOUNT_LIFE] }));
  const result = await s
    .administration()
    .readAccountUsage({ actorId: ACTOR, targetUserId: TARGET });
  assert.equal(
    s.sent[0]!.text,
    'begin isolation level repeatable read read only',
  );
  assert.equal(s.sent[1]!.text, "set local transaction_timeout = '5s'");
  assert.ok(!s.sent.some((q) => /pg_advisory/.test(q.text)));
  assert.ok(result.status === 'account', JSON.stringify(result));
  assert.equal(result.enabled, false);
  assert.deepEqual(result.allowance, { status: 'missing' });
  assert.deepEqual(result.platformPolicy, { status: 'missing' });
  assert.deepEqual(result.lifetimeUsage, {
    settledMicrousd: '30',
    heldMicrousd: '600',
  });
  assert.ok(result.accountPolicy.status === 'effective');
  assert.equal(result.accountPolicy.rules[0]!.remainingMicrousd, '-130');
  assert.equal(result.transport, 'live');
  assert.equal(result.laneId, LANE);
  assert.deepEqual(result.administrativeContext, {
    status: 'present',
    mode: 'disabled',
    revision: '3',
    unresolvedEffect: false,
    unacknowledgedHold: true,
    resumeRequired: true,
  });
});

test('read: untrusted policy is unavailable, never partial; no single lane shows no money', async () => {
  const read = (over: Partial<World>) =>
    scripted(world(over))
      .administration()
      .readAccountUsage({ actorId: ACTOR, targetUserId: TARGET });
  assert.deepEqual(await read({ digest: 'f'.repeat(64) }), {
    status: 'unavailable',
  });
  assert.deepEqual(
    await read({ rules: [{ ...OTHER_RULE, key: 'sponsored-lifetime' }] }),
    { status: 'unavailable' },
  );
  assert.deepEqual(await read({ accounts: [] }), {
    status: 'missingAccount',
    observedAt: NOW,
  });
  for (const [lanes, status] of [
    [[], 'missing'],
    [[LANE, uuid(9)], 'ambiguous'],
  ] as const) {
    assert.deepEqual(await read({ lanes: [...lanes] }), {
      status: 'accountWithoutLane',
      accountId: ACCOUNT,
      enabled: false,
      accountRevision: '4',
      observedAt: NOW,
      administrativeContext: { status },
    });
  }
});

test('the factory refuses a malformed grant list', () => {
  const build = (grants: readonly AdministrationGrant[]) => () =>
    scripted(world()).administration([...grants]);
  assert.throws(build([grant('control.enter', { resourceUserId: TARGET })]));
  assert.throws(build([grant('account.usage.read', { resourceUserId: null })]));
  assert.throws(
    build([
      grant('control.enter', { environment: 'offscreen-ffffffffffffffff' }),
    ]),
  );
  assert.throws(build([grant('control.enter'), grant('control.enter')]));
  assert.throws(
    build([
      grant('control.enter'),
      grant('control.enter', { designationId: uuid(7) }),
    ]),
  );
});
