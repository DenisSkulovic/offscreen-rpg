import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatAcceptanceReport,
  probeAnonymousMe,
  readAcceptanceContext,
  resolveAcceptanceArgs,
} from './stack-acceptance.mjs';
import { assessAcceptance } from './stack-acceptance-assessment.mjs';
import { assessBrowserProof } from './stack-browser-proof.mjs';
import { EXPECTED_IMPORT_ROOTS } from './stack-health.mjs';
import { CONTEXT_NAME } from './stack-pins.mjs';

const NAMES = [
  ['lab-edge', 'game-web'],
  ['lab-edge', 'game-api'],
  ['lab-authority', 'game-authority'],
  ['lab-workers', 'game-control'],
  ['lab-workers', 'game-executor'],
  ['lab-workers', 'game-relay'],
];
const passing = (overrides = {}) => ({
  mode: 'check',
  context: CONTEXT_NAME,
  apiServerAddress: '127.0.0.1',
  migration: 'complete',
  deployments: NAMES.map(([namespace, name]) => ({
    namespace,
    name,
    ready: true,
  })),
  importRoots: { ...EXPECTED_IMPORT_ROOTS },
  origin: 'http://127.0.0.1:3000',
  actor: { email: 'p@example.test', role: 'player' },
  wrongActorStatus: 403,
  storyId: 's1',
  checkpointId: 'c1',
  ...overrides,
});

test('arguments: modes, refusals and defaults', () => {
  assert.deepEqual(resolveAcceptanceArgs([]), {
    ok: true,
    mode: 'check',
    execute: false,
  });
  assert.equal(resolveAcceptanceArgs(['warm']).mode, 'warm');
  for (const argv of [
    ['reset'],
    ['--reset'],
    ['cold', 'warm'],
    ['--execute'],
  ]) {
    const result = resolveAcceptanceArgs(argv);
    assert.deepEqual([result.ok, result.exitCode], [false, 2]);
  }
});

test('a complete observation is accepted and plans no commands', () => {
  const report = assessAcceptance(passing());
  assert.deepEqual(report.diagnostics, []);
  assert.deepEqual(
    [report.ok, report.exitCode, report.commands],
    [true, 0, []],
  );
});

test('only an executed, clean warm run plans the dev command', () => {
  const warm = passing({
    mode: 'warm',
    execute: true,
    preserved: { email: 'p@example.test', storyId: 's1', checkpointId: 'c1' },
  });
  assert.deepEqual(assessAcceptance(warm).commands, [['pnpm', 'dev']]);
  assert.deepEqual(assessAcceptance({ ...warm, execute: false }).commands, []);
  const lost = assessAcceptance({ ...warm, preserved: null });
  assert.match(lost.diagnostics[0], /warm repeat did not preserve/);
  assert.deepEqual(lost.commands, []);
});

test('each missing proof produces its own refusal', () => {
  const cases = [
    [{ portConflict: true }, /non-owned listener/],
    [{ composeBootPresent: true }, /Compose boot path/],
    [{ actor: null }, /without a signed-in player/],
    [{ healthOnly: true }, /without a signed-in player/],
    [
      { actor: { email: 'a', role: 'staff' } },
      /role must be player; got staff/,
    ],
    [{ origin: 'http://evil' }, /origin http:\/\/evil is not a stable/],
    [{ wrongActorStatus: 200 }, /wrong actor was not denied \(status 200\)/],
    [{ storyId: null }, /no story id/],
    [{ checkpointId: '' }, /no checkpoint id/],
    [{ migration: 'failed' }, /failed/],
    [{ apiServerAddress: '0.0.0.0' }, /not loopback/],
  ];
  for (const [overrides, pattern] of cases) {
    const report = assessAcceptance(passing(overrides));
    assert.equal(report.ok, false, JSON.stringify(overrides));
    assert.ok(
      report.diagnostics.some((d) => pattern.test(d)),
      `${JSON.stringify(overrides)}: ${report.diagnostics}`,
    );
  }
});

test('durations and memory are reported and the report formats', () => {
  const report = assessAcceptance(
    passing({ durations: { coldMs: 4 }, peakMemoryKib: 9 }),
  );
  assert.deepEqual(report.durations, { coldMs: 4, warmMs: null });
  assert.equal(
    formatAcceptanceReport(report),
    [
      'acceptance mode=check ok=true exit=0',
      'elapsed coldMs=4 warmMs=null',
      'peakMemoryKib=9',
      'dataReset=false',
    ].join('\n'),
  );
});

const fullProof = {
  signedIn: true,
  started: true,
  acted: true,
  continued: true,
  readBack: true,
  forked: true,
  adminControlStatus: 200,
  wrongActorStatus: 401,
};

test('browser proof: health-only, missing steps, statuses and residual', () => {
  const healthOnly = assessBrowserProof({ healthOnly: true });
  assert.deepEqual([healthOnly.ok, healthOnly.exitCode], [false, 1]);
  const ok = assessBrowserProof(fullProof);
  assert.deepEqual([ok.ok, ok.diagnostics], [true, []]);
  assert.match(ok.residual[0], /Headlamp desktop Pod delete/);
  const partial = assessBrowserProof({
    ...fullProof,
    forked: false,
    adminControlStatus: 500,
    wrongActorStatus: 200,
  });
  assert.deepEqual(partial.diagnostics, [
    'Browser acceptance missing step: fork.',
    'Staff /control was not readable (status 500).',
    'Wrong actor was not forbidden (status 200).',
  ]);
});

test('browser proof: Headlamp replacement needs a new UID and continuity', () => {
  const base = { ...fullProof, headlampDesktop: true };
  const good = assessBrowserProof({
    ...base,
    podUidBefore: 'a',
    podUidAfter: 'b',
    continuity: true,
  });
  assert.deepEqual([good.ok, good.residual], [true, []]);
  for (const extra of [
    { podUidBefore: 'a', podUidAfter: 'a', continuity: true },
    { podUidBefore: 'a', podUidAfter: 'b', continuity: false },
    { podUidBefore: null, podUidAfter: 'b', continuity: true },
  ]) {
    assert.match(
      assessBrowserProof({ ...base, ...extra }).diagnostics[0],
      /Headlamp Pod replacement/,
    );
  }
});

test('context and anonymous probes read through the injected runner', () => {
  assert.equal(
    readAcceptanceContext(() => ({ status: 0, stdout: ' ctx\n' })),
    'ctx',
  );
  assert.equal(
    readAcceptanceContext(() => ({ status: 1 })),
    null,
  );
  assert.equal(
    readAcceptanceContext(() => ({ status: 0, stdout: ' ' })),
    null,
  );
  const seen = [];
  const probed = probeAnonymousMe((argv) => {
    seen.push(argv);
    return { status: 0, stdout: '401' };
  });
  assert.deepEqual(probed, {
    origin: 'http://127.0.0.1:3000',
    wrongActorStatus: 401,
  });
  assert.equal(seen[0].at(-1), 'http://127.0.0.1:3000/api/me');
  assert.deepEqual(
    probeAnonymousMe(() => ({ status: 7 })),
    {
      origin: null,
      wrongActorStatus: null,
    },
  );
});
