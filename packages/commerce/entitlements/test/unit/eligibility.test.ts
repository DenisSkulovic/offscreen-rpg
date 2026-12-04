import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveEligibility } from '../../src/index.js';

// Fixtures are deliberately malformed in place; the evaluator input is unknown.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;

const UUID_A = '10000000-0000-4000-8000-000000000001';
const GRANT_ID = '20000000-0000-4000-8000-000000000001';
const TIME = new Date('2026-12-04T12:00:00.000Z');

const request = (): Obj => ({
  accountId: UUID_A,
  beneficiaryUserId: 'user-a',
  capability: 'text.generate',
  routeId: 'text',
  routeVersion: 'v1',
  purpose: 'story-turn',
  resource: { kind: 'story', storyId: 'story-a' },
});

const route = (routeId: string, routeVersion: string) => ({
  routeId,
  routeVersion,
});

const authority = (): Obj => ({
  kind: 'current',
  schemaVersion: 1,
  platform: {
    schemaVersion: 1,
    scope: 'platform',
    scopeKey: 'platform',
    revision: '1',
    enabled: true,
    capabilities: ['text.generate'],
    allowedRoutes: [route('text', 'v1'), route('text', 'v2')],
    restrictions: [],
  },
  account: {
    schemaVersion: 1,
    scope: 'account',
    scopeKey: UUID_A,
    revision: '2',
    enabled: true,
    capabilities: ['text.generate'],
    allowedRoutes: [route('text', 'v1'), route('other', 'v1')],
    restrictions: [],
  },
  story: {
    schemaVersion: 1,
    scope: 'story',
    scopeKey: 'story-a',
    revision: '3',
    restrictions: [],
  },
  accountGrant: {
    schemaVersion: 1,
    scope: 'account',
    id: GRANT_ID,
    revision: '4',
    accountId: UUID_A,
    beneficiaryUserId: 'user-a',
    capability: 'text.generate',
    enabled: true,
    revokedAt: null,
    expiry: { kind: 'at', at: '2026-12-04T12:01:00.000Z' },
    issuerId: 'issuer-fixture',
    approvalId: 'approval-fixture',
    restrictions: [],
  },
  operationGrant: { requiredByPolicy: false, applicableGrant: null },
});

const nonStory = (): { req: Obj; auth: Obj } => {
  const req = request();
  req.resource = { kind: 'non-story' };
  const auth = authority();
  auth.story = null;
  auth.accountGrant.expiry = { kind: 'never' };
  return { req, auth };
};

const run = (req: unknown, auth: unknown, time: unknown = TIME) =>
  resolveEligibility(req, auth, time);

const denies = (
  req: unknown,
  auth: unknown,
  reason: string,
  time: unknown = TIME,
) => assert.deepEqual(run(req, auth, time), { kind: 'denied', reason });

const rule = (id: string, kind: string, extra: Obj): Obj => ({
  schemaVersion: 1,
  id,
  revision: '1',
  kind,
  ...extra,
});

test('positive control: full eligible output and provenance', () => {
  const req = request();
  const auth = authority();
  const before = structuredClone({ req, auth });
  const result = run(req, auth);
  assert.deepEqual(result, {
    kind: 'eligible',
    evidence: {
      request: request(),
      decisionTime: '2026-12-04T12:00:00.000Z',
      scopes: [
        { scope: 'platform', scopeKey: 'platform', revision: '1' },
        { scope: 'account', scopeKey: UUID_A, revision: '2' },
        { scope: 'story', scopeKey: 'story-a', revision: '3' },
      ],
      accountGrant: {
        id: GRANT_ID,
        revision: '4',
        accountId: UUID_A,
        beneficiaryUserId: 'user-a',
        issuerId: 'issuer-fixture',
        approvalId: 'approval-fixture',
      },
      operationGrant: { requiredByPolicy: false, applicableGrant: null },
      earliestExpiry: '2026-12-04T12:01:00.000Z',
    },
    effective: {
      capability: 'text.generate',
      allowedRoutes: [route('text', 'v1')],
      purpose: 'story-turn',
      resource: { kind: 'story', storyId: 'story-a' },
      earliestExpiry: '2026-12-04T12:01:00.000Z',
      appliedRestrictions: [],
    },
  });
  assert.deepEqual({ req, auth }, before);
});

test('positive non-story with never-expiring grant', () => {
  const { req, auth } = nonStory();
  const result = run(req, auth);
  assert.equal(result.kind, 'eligible');
  if (result.kind === 'eligible') {
    assert.equal(result.evidence.scopes.length, 2);
    assert.equal(result.evidence.earliestExpiry, null);
  }
});

test('positive narrower rules keep exact applied provenance', () => {
  const auth = authority();
  const storyRule = rule('r-story', 'routes', {
    values: [route('text', 'v1')],
  });
  const grantRule = rule('r-story', 'purpose', { value: 'story-turn' });
  auth.story.restrictions = [storyRule];
  auth.accountGrant.restrictions = [grantRule];
  auth.accountGrant.purpose = 'story-turn';
  const result = run(request(), auth);
  assert.equal(result.kind, 'eligible');
  if (result.kind === 'eligible') {
    assert.deepEqual(result.effective.appliedRestrictions, [
      {
        source: {
          kind: 'scope',
          scope: { scope: 'story', scopeKey: 'story-a', revision: '3' },
        },
        rule: storyRule,
      },
      {
        source: { kind: 'account-grant', grantId: GRANT_ID, revision: '4' },
        rule: grantRule,
      },
    ]);
  }
});

test('route and rule order normalize to identical output', () => {
  const a = authority();
  const b = authority();
  a.platform.allowedRoutes = [route('text', 'v1'), route('text', 'v2')];
  a.account.allowedRoutes = [route('text', 'v1'), route('text', 'v2')];
  b.platform.allowedRoutes = [route('text', 'v2'), route('text', 'v1')];
  b.account.allowedRoutes = [route('text', 'v2'), route('text', 'v1')];
  const r1 = rule('a', 'purpose', { value: 'story-turn' });
  const r2 = rule('b', 'enabled', { value: true });
  a.account.restrictions = [r1, r2];
  b.account.restrictions = [r2, r1];
  const out = run(request(), a);
  assert.deepEqual(out, run(request(), b));
  assert.equal(out.kind, 'eligible');
  if (out.kind === 'eligible') {
    assert.deepEqual(out.effective.allowedRoutes, [
      route('text', 'v1'),
      route('text', 'v2'),
    ]);
  }
});

test('same rule ID across sources keeps separate provenance', () => {
  const auth = authority();
  auth.platform.restrictions = [rule('same', 'enabled', { value: true })];
  auth.account.restrictions = [rule('same', 'enabled', { value: true })];
  const out = run(request(), auth);
  assert.equal(out.kind, 'eligible');
  if (out.kind === 'eligible') {
    assert.equal(out.effective.appliedRestrictions.length, 2);
  }
});

const tableCases = (
  group: string,
  cases: [string, (a: Obj, r: Obj) => void, string][],
) => {
  for (const [name, mutate, reason] of cases) {
    test(`${group}: ${name} -> ${reason}`, () => {
      const req = request();
      const auth = authority();
      mutate(auth, req);
      denies(req, auth, reason);
    });
  }
};

tableCases('request', [
  ['missing field', (_a, r) => delete r.purpose, 'invalid-request'],
  ['extra field', (_a, r) => (r.extra = 1), 'invalid-request'],
  [
    'wrong capability',
    (_a, r) => (r.capability = 'image.generate'),
    'invalid-request',
  ],
  ['malformed UUID', (_a, r) => (r.accountId = 'nope'), 'invalid-request'],
  [
    'bad resource discriminant',
    (_a, r) => (r.resource = { kind: 'x' }),
    'invalid-request',
  ],
  [
    'nested resource extra',
    (_a, r) => (r.resource = { kind: 'non-story', extra: 1 }),
    'invalid-request',
  ],
]);

for (const [name, value] of [
  ['invalid Date', new Date(Number.NaN)],
  ['null', null],
  ['string', '2026-12-04T12:00:00.000Z'],
  ['number', 1_780_000_000_000],
] as const) {
  test(`time: ${name} -> invalid-time`, () => {
    denies(request(), authority(), 'invalid-time', value);
  });
}

test('decision-time domain: expanded years are invalid-time, not expiry', () => {
  for (const iso of [
    '+010000-01-01T00:00:00.000Z',
    '-000001-01-01T00:00:00.000Z',
  ]) {
    const date = new Date(iso);
    assert.ok(Number.isFinite(date.getTime()));
    const { req, auth } = nonStory();
    denies(req, auth, 'invalid-time', date);
  }
});

test('decision-time domain: canonical endpoints are eligible', () => {
  for (const iso of [
    '0000-01-01T00:00:00.000Z',
    '9999-12-31T23:59:59.999Z',
    '2026-12-04T12:00:00.000Z',
  ]) {
    const { req, auth } = nonStory();
    const out = run(req, auth, new Date(iso));
    assert.equal(out.kind, 'eligible');
    if (out.kind === 'eligible') {
      assert.equal(out.evidence.decisionTime, iso);
      assert.equal(out.evidence.earliestExpiry, null);
    }
  }
});

test('authority availability', () => {
  assert.deepEqual(run(request(), { kind: 'unavailable' }), {
    kind: 'unavailable',
  });
  denies(request(), { kind: 'stale' }, 'stale-authority');
  denies(request(), undefined, 'invalid-authority');
  denies(request(), { kind: 'other' }, 'invalid-authority');
  denies(request(), { kind: 'stale', extra: 1 }, 'invalid-authority');
});

tableCases('authority shape', [
  ['unknown schemaVersion', (a) => (a.schemaVersion = 2), 'invalid-authority'],
  ['extra envelope field', (a) => (a.extra = 1), 'invalid-authority'],
  ['missing platform', (a) => delete a.platform, 'invalid-authority'],
  ['missing account', (a) => delete a.account, 'invalid-authority'],
  ['missing story property', (a) => delete a.story, 'invalid-authority'],
  [
    'missing restrictions array',
    (a) => delete a.account.restrictions,
    'invalid-authority',
  ],
  ['missing grant', (a) => delete a.accountGrant, 'invalid-authority'],
  [
    'grant unknown version',
    (a) => (a.accountGrant.schemaVersion = 2),
    'invalid-authority',
  ],
  [
    'grant missing expiry',
    (a) => delete a.accountGrant.expiry,
    'invalid-authority',
  ],
  [
    'grant invalid expiry timestamp',
    (a) => (a.accountGrant.expiry = { kind: 'at', at: '2026-12-04' }),
    'invalid-authority',
  ],
  [
    'grant invalid revokedAt',
    (a) => (a.accountGrant.revokedAt = 'x'),
    'invalid-authority',
  ],
  [
    'grant missing issuer',
    (a) => delete a.accountGrant.issuerId,
    'invalid-authority',
  ],
  [
    'grant missing approval',
    (a) => delete a.accountGrant.approvalId,
    'invalid-authority',
  ],
]);

tableCases('operation grant H01', [
  [
    'required true',
    (a) =>
      (a.operationGrant = { requiredByPolicy: true, applicableGrant: null }),
    'invalid-authority',
  ],
  [
    'true with present object',
    (a) =>
      (a.operationGrant = {
        requiredByPolicy: true,
        applicableGrant: { id: GRANT_ID },
      }),
    'invalid-authority',
  ],
  [
    'false with present matching grant',
    (a) =>
      (a.operationGrant = {
        requiredByPolicy: false,
        applicableGrant: { ...a.accountGrant, runId: GRANT_ID },
      }),
    'invalid-authority',
  ],
  [
    'missing operationGrant',
    (a) => delete a.operationGrant,
    'invalid-authority',
  ],
  [
    'missing requiredByPolicy',
    (a) => (a.operationGrant = { applicableGrant: null }),
    'invalid-authority',
  ],
  [
    'missing applicableGrant',
    (a) => (a.operationGrant = { requiredByPolicy: false }),
    'invalid-authority',
  ],
  [
    'undefined instead of null',
    (a) =>
      (a.operationGrant = {
        requiredByPolicy: false,
        applicableGrant: undefined,
      }),
    'invalid-authority',
  ],
  [
    '0 instead of false',
    (a) => (a.operationGrant.requiredByPolicy = 0),
    'invalid-authority',
  ],
  [
    "'false' instead of false",
    (a) => (a.operationGrant.requiredByPolicy = 'false'),
    'invalid-authority',
  ],
  [
    'extra nested field',
    (a) => (a.operationGrant.extra = 1),
    'invalid-authority',
  ],
  [
    'unknown top-level grant field',
    (a) => (a.operationGrant2 = {}),
    'invalid-authority',
  ],
]);

test('operation grant: same tuple for tasks A/B with A run grant refuses', () => {
  for (const taskId of ['task-a', 'task-b']) {
    const auth = authority();
    auth.operationGrant = {
      requiredByPolicy: false,
      applicableGrant: { runId: 'run-a', taskId },
    };
    denies(request(), auth, 'invalid-authority');
  }
});

tableCases('no run-bound relabel', [
  [
    'runId on account grant',
    (a) => (a.accountGrant.runId = 'run-a'),
    'invalid-authority',
  ],
  [
    'operation scope',
    (a) => (a.accountGrant.scope = 'operation'),
    'invalid-authority',
  ],
  ['extra taskId', (a) => (a.accountGrant.taskId = 't'), 'invalid-authority'],
]);

tableCases('scopes', [
  [
    'wrong account scope key',
    (a) => (a.account.scopeKey = '10000000-0000-4000-8000-000000000009'),
    'scope-mismatch',
  ],
  ['story null for story request', (a) => (a.story = null), 'scope-mismatch'],
  [
    'foreign story key',
    (a) => (a.story.scopeKey = 'story-b'),
    'scope-mismatch',
  ],
]);

test('scopes: story present for non-story request', () => {
  const { req, auth } = nonStory();
  auth.story = authority().story;
  denies(req, auth, 'scope-mismatch');
});

tableCases('grant binding', [
  [
    'different account',
    (a) => (a.accountGrant.accountId = '10000000-0000-4000-8000-000000000009'),
    'grant-mismatch',
  ],
  [
    'different beneficiary',
    (a) => (a.accountGrant.beneficiaryUserId = 'user-b'),
    'grant-mismatch',
  ],
  [
    'mismatching purpose',
    (a) => (a.accountGrant.purpose = 'other'),
    'grant-mismatch',
  ],
  [
    'mismatching resource',
    (a) => (a.accountGrant.resource = { kind: 'story', storyId: 'story-b' }),
    'grant-mismatch',
  ],
  ['disabled', (a) => (a.accountGrant.enabled = false), 'grant-inactive'],
  [
    'revoked',
    (a) => (a.accountGrant.revokedAt = '2026-12-01T00:00:00.000Z'),
    'grant-inactive',
  ],
  [
    'expiry at equality',
    (a) =>
      (a.accountGrant.expiry = { kind: 'at', at: '2026-12-04T12:00:00.000Z' }),
    'grant-inactive',
  ],
  [
    'expired',
    (a) =>
      (a.accountGrant.expiry = { kind: 'at', at: '2026-12-04T11:00:00.000Z' }),
    'grant-inactive',
  ],
]);

tableCases('capability and route', [
  [
    'platform disabled',
    (a) => (a.platform.enabled = false),
    'capability-denied',
  ],
  ['account disabled', (a) => (a.account.enabled = false), 'capability-denied'],
  [
    'platform empty capabilities',
    (a) => (a.platform.capabilities = []),
    'capability-denied',
  ],
  [
    'account empty capabilities',
    (a) => (a.account.capabilities = []),
    'capability-denied',
  ],
  [
    'platform empty routes',
    (a) => (a.platform.allowedRoutes = []),
    'route-denied',
  ],
  [
    'account empty routes',
    (a) => (a.account.allowedRoutes = []),
    'route-denied',
  ],
  ['route mismatch', (_a, r) => (r.routeId = 'other'), 'route-denied'],
  ['version mismatch', (_a, r) => (r.routeVersion = 'v2'), 'route-denied'],
  [
    'story routes narrow to empty',
    (a) => (a.story.restrictions = [rule('n', 'routes', { values: [] })]),
    'route-denied',
  ],
  [
    'grant routes narrow away request',
    (a) =>
      (a.accountGrant.restrictions = [
        rule('n', 'routes', { values: [route('text', 'v2')] }),
      ]),
    'route-denied',
  ],
]);

tableCases('rule semantics', [
  [
    'story enabled false',
    (a) => (a.story.restrictions = [rule('e', 'enabled', { value: false })]),
    'restriction-denied',
  ],
  [
    'account enabled false',
    (a) => (a.account.restrictions = [rule('e', 'enabled', { value: false })]),
    'restriction-denied',
  ],
  [
    'purpose mismatch',
    (a) => (a.story.restrictions = [rule('p', 'purpose', { value: 'x' })]),
    'restriction-denied',
  ],
  [
    'resource mismatch',
    (a) =>
      (a.account.restrictions = [
        rule('r', 'resource', { value: { kind: 'non-story' } }),
      ]),
    'restriction-denied',
  ],
  [
    'later true cannot widen earlier false',
    (a) => {
      a.platform.restrictions = [rule('e', 'enabled', { value: false })];
      a.account.restrictions = [rule('e', 'enabled', { value: true })];
    },
    'restriction-denied',
  ],
  [
    'duplicate rule id different kind',
    (a) =>
      (a.story.restrictions = [
        rule('d', 'enabled', { value: true }),
        { ...rule('d', 'purpose', { value: 'story-turn' }), revision: '2' },
      ]),
    'invalid-authority',
  ],
  [
    'duplicate route pair in rule',
    (a) =>
      (a.story.restrictions = [
        rule('d', 'routes', {
          values: [route('text', 'v1'), route('text', 'v1')],
        }),
      ]),
    'invalid-authority',
  ],
  [
    'duplicate route pair in base',
    (a) =>
      (a.platform.allowedRoutes = [route('text', 'v1'), route('text', 'v1')]),
    'invalid-authority',
  ],
  [
    'unknown rule kind',
    (a) => (a.story.restrictions = [rule('u', 'quota', { value: 1 })]),
    'invalid-authority',
  ],
  [
    'rule extra nested field',
    (a) =>
      (a.story.restrictions = [
        rule('u', 'enabled', { value: true, extra: 1 }),
      ]),
    'invalid-authority',
  ],
  [
    'unsupported funding field',
    (a) => (a.account.maxMicrousdPerOperation = '5'),
    'invalid-authority',
  ],
  [
    'rule wrong version',
    (a) =>
      (a.story.restrictions = [
        { ...rule('v', 'enabled', { value: true }), schemaVersion: 2 },
      ]),
    'invalid-authority',
  ],
  [
    'rule wrong revision',
    (a) =>
      (a.story.restrictions = [
        { ...rule('v', 'enabled', { value: true }), revision: '0' },
      ]),
    'invalid-authority',
  ],
  [
    'more than 20 rules',
    (a) =>
      (a.story.restrictions = Array.from({ length: 21 }, (_, i) =>
        rule(`r${i}`, 'enabled', { value: true }),
      )),
    'invalid-authority',
  ],
  [
    'more than 20 routes',
    (a) =>
      (a.platform.allowedRoutes = Array.from({ length: 21 }, (_, i) =>
        route('text', `v${i}`),
      )),
    'invalid-authority',
  ],
]);

test('rule semantics: grant wider route rule cannot add excluded route', () => {
  const auth = authority();
  auth.accountGrant.restrictions = [
    rule('w', 'routes', {
      values: [route('other', 'v1'), route('text', 'v1')],
    }),
  ];
  const req = request();
  req.routeId = 'other';
  denies(req, auth, 'route-denied');
  const ok = run(request(), auth);
  assert.equal(ok.kind, 'eligible');
  if (ok.kind === 'eligible') {
    assert.deepEqual(ok.effective.allowedRoutes, [route('text', 'v1')]);
  }
});

test('evidence: revision change changes evidence only; no ambient time', () => {
  const base = run(request(), authority());
  const auth = authority();
  auth.platform.revision = '9';
  const changed = run(request(), auth);
  assert.equal(base.kind, 'eligible');
  assert.equal(changed.kind, 'eligible');
  if (base.kind === 'eligible' && changed.kind === 'eligible') {
    assert.notDeepEqual(base.evidence, changed.evidence);
    assert.deepEqual(base.effective, changed.effective);
  }
  assert.deepEqual(run(request(), authority()), base);
});

test('refusals carry no evidence or effective value', () => {
  const out = run(request(), { kind: 'stale' }) as Obj;
  assert.equal('evidence' in out, false);
  assert.equal('effective' in out, false);
});
