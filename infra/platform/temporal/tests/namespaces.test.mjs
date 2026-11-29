import assert from 'node:assert/strict';
import test from 'node:test';
import { describeTemporalNamespace, createTemporalNamespace, parseTemporalDescribe, observeRegisteredDevNamespace } from '../namespaces.mjs';
import {
  createQualificationNamespace,
  assertQualificationNamespaceAdmission,
  QualificationNamespaceError,
} from '../namespaces.mjs';
import { DEV_API_PORT_RANGE, readKindProfile } from '../../../clusters/kind/manager/config.mjs';
import { DEV_BASELINE_NAMESPACE, DEV_CLUSTER_OWNER } from '../../../clusters/kind/manager/dev-bootstrap.mjs';

const body = JSON.stringify({
  namespaceInfo: { id: 'namespace-id', name: 'offscreen-dev-1' },
  config: { workflowExecutionRetentionTtl: '86400s' },
});

test('describe verifies the expected namespace identity and retention', () => {
  const calls = [];
  const result = describeTemporalNamespace('dev', 'offscreen-dev-1', {
    run(command, args) {
      calls.push({ command, args });
      return { ok: true, status: 0, stdout: body };
    },
  });
  assert.deepEqual(result, { status: 'ready', id: 'namespace-id', retentionSeconds: 86400 });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].args.includes('deploy/temporal-admintools'));
  assert.ok(calls[0].args.includes('kind-offscreen-dev'));
  assert.equal(parseTemporalDescribe(body, 0, 'offscreen-dev-2').status, 'malformed-output');
});

test('transport failure and generic not-found errors are not namespace absence', () => {
  for (const failure of [
    { ok: false, status: 1, stderr: 'pods "temporal-admintools" not found' },
    { ok: false, status: null, timedOut: true, stderr: 'NamespaceNotFound' },
  ]) {
    assert.equal(describeTemporalNamespace('dev', 'offscreen-dev-1', { run: () => failure }).status, 'command-failed');
  }
  assert.equal(parseTemporalDescribe('Namespace offscreen-dev-1 is not found', 1, 'offscreen-dev-1').status, 'absent');
  assert.equal(parseTemporalDescribe('Namespace offscreen-dev-2 is not found', 1, 'offscreen-dev-1').status, 'command-failed');
});

test('namespace registration refuses invalid inputs before invoking commands', () => {
  const run = () => assert.fail('invalid namespace input must not run commands');
  assert.throws(() => createTemporalNamespace('dev', '--namespace', 1, { run }), /invalid/);
  assert.throws(() => createTemporalNamespace('release', 'default', 0, { run }), /invalid/);
});

test('registration tolerates only explicit same-name already-exists race', () => {
  const run = (command, args) => {
    assert.equal(command, 'kubectl');
    assert.ok(args.includes('kind-offscreen-release'));
    assert.ok(args.includes('3d'));
    return { ok: false, status: 1, stderr: 'Namespace default already exists' };
  };
  assert.doesNotThrow(() => createTemporalNamespace('release', 'default', 3, { run }));
  assert.throws(() => createTemporalNamespace('release', 'default', 3, {
    run: () => ({ ok: false, status: 1, stderr: 'pods already exists' }),
  }), /create failed/);
});

// ---- strict qualification namespace owner ----
const devKind = readKindProfile('dev');
const QNAME = 'offscreen-agent-poc-0123456789ab';
const goodTarget = Object.freeze({
  ok: true, profileId: 'dev', clusterName: devKind.clusterName, contextName: devKind.contextName,
  port: DEV_API_PORT_RANGE.start, baselineUid: 'uid-1',
});
const readyBody = (name = QNAME, id = 'ns-id-1', ttl = '86400s') => JSON.stringify({
  namespaceInfo: { id, name }, config: { workflowExecutionRetentionTtl: ttl },
});
const okRes = (stdout = '') => ({ ok: true, status: 0, stdout, stderr: '', timedOut: false, missing: false });
const absent = (stderr = `Error: Namespace ${QNAME} is not found.`, status = 1) =>
  ({ ok: false, status, stdout: '', stderr, timedOut: false, missing: false });

/** Fake cluster: target calls answered from `state`, exec calls from `responders`. */
function fakeCluster({ describes = [], create = okRes(), uid = () => 'uid-1', port = DEV_API_PORT_RANGE.start } = {}) {
  const calls = { target: 0, describe: 0, create: 0, other: [], order: [] };
  const queue = [...describes];
  const run = (command, args) => {
    if (command === 'kind') { calls.target += 1; calls.order.push('target'); return okRes(`${devKind.clusterName}\n`); }
    if (args.includes('config')) {
      const cl = `kind-${devKind.clusterName}`;
      return okRes(JSON.stringify({
        clusters: [{ name: cl, cluster: { server: `https://127.0.0.1:${port}` } }],
        contexts: [{ name: devKind.contextName, context: { cluster: cl, user: cl } }],
        users: [{ name: cl, user: {} }],
      }));
    }
    if (args.includes('namespace') && args.includes(DEV_BASELINE_NAMESPACE) && args.includes('get')) {
      return okRes(JSON.stringify({ metadata: { name: DEV_BASELINE_NAMESPACE, uid: uid(),
        labels: { 'offscreen.dev/owner': DEV_CLUSTER_OWNER } } }));
    }
    if (args.includes('describe')) {
      calls.describe += 1; calls.order.push('describe');
      assert.ok(args.includes(QNAME));
      return queue.length ? queue.shift() : absent();
    }
    if (args.includes('create')) {
      calls.create += 1; calls.order.push('create');
      assert.deepEqual(args.slice(args.indexOf('create')), ['create', '--namespace', QNAME, '--retention', '1d', '--address', 'temporal-frontend:7233']);
      return typeof create === 'function' ? create() : create;
    }
    calls.other.push({ command, args });
    return absent('unscripted');
  };
  return { run, calls };
}
const opts = (run, extra = {}) => ({ authorized: true, retentionDays: 1, expectedTarget: { ...goodTarget }, run, ...extra });
const refuse = (fn, code) => assert.throws(fn, (e) => e instanceof QualificationNamespaceError && e.code === code, code);

test('strict create: ordered exact describe/create/describe, one create, frozen owned admission', () => {
  const { run, calls } = fakeCluster({ describes: [absent(), okRes(readyBody())] });
  const admission = createQualificationNamespace('dev', QNAME, opts(run));
  assert.deepEqual(calls.order.filter((o) => o !== 'target'), ['describe', 'create', 'describe']);
  assert.equal(calls.create, 1);
  assert.equal(calls.other.length, 0);
  assert.equal(calls.target, 4); // verify, recheck-before-create, recheck-after-create, final recheck
  assert.ok(Object.isFrozen(admission) && Object.isFrozen(admission.target));
  assert.deepEqual({ ...admission, attemptId: undefined }, {
    profileId: 'dev', name: QNAME, id: 'ns-id-1', retentionSeconds: 86400, target: goodTarget, attemptId: undefined,
  });
  assert.match(admission.attemptId, /^[0-9a-f-]{36}$/);
  const again = fakeCluster({ describes: [okRes(readyBody())] });
  assert.equal(assertQualificationNamespaceAdmission(admission, { run: again.run }), admission);
  assert.equal(again.calls.create, 0);
});

test('strict create: invalid input refuses before any command', () => {
  const run = () => assert.fail('no command for invalid input');
  refuse(() => createQualificationNamespace('dev', QNAME, opts(run, { authorized: 'true' })), 'not-authorized');
  refuse(() => createQualificationNamespace('release', QNAME, opts(run)), 'invalid-profile');
  for (const bad of ['default', 'offscreen-agent-poc-short', `offscreen-agent-poc-${'a'.repeat(36)}`, 'offscreen-agent-poc-UPPERCASE1', 5]) {
    refuse(() => createQualificationNamespace('dev', bad, opts(run)), 'invalid-name');
  }
  for (const r of [0, 2, '1', 1.5, undefined]) {
    refuse(() => createQualificationNamespace('dev', QNAME, opts(run, { retentionDays: r })), 'invalid-retention');
  }
  for (const t of [undefined, null, { ...goodTarget, ok: false }, { ...goodTarget, profileId: 'release' }]) {
    refuse(() => createQualificationNamespace('dev', QNAME, opts(run, { expectedTarget: t })), 'invalid-target');
  }
});

test('strict create: expected target must equal the verified six-field projection', () => {
  for (const field of ['clusterName', 'contextName', 'port', 'baselineUid']) {
    const { run, calls } = fakeCluster();
    const bad = { ...goodTarget, [field]: field === 'port' ? goodTarget.port + 1 : 'other' };
    refuse(() => createQualificationNamespace('dev', QNAME, opts(run, { expectedTarget: bad })), 'target-drift');
    assert.equal(calls.describe + calls.create, 0);
  }
  const { run, calls } = fakeCluster();
  refuse(() => createQualificationNamespace('dev', QNAME, opts(run, { expectedTarget: { ...goodTarget, ok: undefined } })), 'invalid-target');
  assert.equal(calls.describe + calls.create, 0);
});

test('strict create: existing namespace refuses even when retention matches', () => {
  const { run, calls } = fakeCluster({ describes: [okRes(readyBody())] });
  refuse(() => createQualificationNamespace('dev', QNAME, opts(run)), 'namespace-exists');
  assert.equal(calls.create, 0);
  assert.equal(calls.describe, 1);
});

test('strict create: only exact name-specific absence is accepted', () => {
  const accepted = [
    `Namespace ${QNAME} is not found`, `namespace ${QNAME} not found.`, `Error: Namespace "${QNAME}" does not exist.`,
    `Namespace '${QNAME}' is not found\ncommand terminated with exit code 1`,
  ];
  for (const stderr of accepted) {
    const { run, calls } = fakeCluster({ describes: [absent(stderr), okRes(readyBody())] });
    createQualificationNamespace('dev', QNAME, opts(run));
    assert.equal(calls.create, 1, stderr);
  }
  const rejected = [
    absent('NamespaceNotFound'), absent('Error: namespace not found'), absent('pods "temporal-admintools" not found'),
    absent('Namespace offscreen-agent-poc-ffffffffffff is not found'),
    absent(`Namespace "${QNAME}' is not found`), absent(`Namespace ${QNAME}x is not found`),
    absent(`xNamespace ${QNAME} is not found`), absent(`Namespace ${QNAME} is not found\nsomething else`),
    absent(`Namespace ${QNAME} is not found\ncommand terminated with exit code 2`),
    absent(`Namespace ${QNAME} is not found\nNamespace ${QNAME} is not found`),
    absent(`Namespace ${QNAME} is not found\ncommand terminated with exit code 1\ncommand terminated with exit code 1`),
    absent(`NamespaceNotFound\nNamespace ${QNAME} is not found`),
    { ...absent(), stdout: '{}' }, { ...absent(), timedOut: true }, { ...absent(), missing: true },
    { ...absent(), status: 0 }, { ...absent(), status: null }, { ...absent(), status: '1' }, { ...absent(), ok: true },
    { ok: false, status: 1, stdout: '', timedOut: false, missing: false }, undefined,
  ];
  for (const bad of rejected) {
    const { run, calls } = fakeCluster({ describes: [bad] });
    refuse(() => createQualificationNamespace('dev', QNAME, opts(run)), 'absence-ambiguous');
    assert.equal(calls.create, 0, JSON.stringify(bad));
  }
});

test('strict create: exact native CLI wrapped absence, both names and transport must match', () => {
  // Observed on dev in DE-E1-03 at 880e9086; substitute the fixture's reserved name only.
  const line = `Error: unable to describe namespace ${QNAME}: Namespace ${QNAME} is not found.`;
  const trailer = 'command terminated with exit code 1';
  const observed = absent(`${line}\n${trailer}\n`);
  const { run, calls } = fakeCluster({ describes: [observed, okRes(readyBody())] });
  createQualificationNamespace('dev', QNAME, opts(run));
  assert.deepEqual(calls.order.filter((o) => o !== 'target'), ['describe', 'create', 'describe']);
  assert.equal(calls.create, 1);
  const other = 'offscreen-agent-poc-ffffffffffff';
  for (const bad of [
    absent(`Error: unable to describe namespace ${other}: Namespace ${QNAME} is not found.\n${trailer}\n`),
    absent(`Error: unable to describe namespace ${QNAME}: Namespace ${other} is not found.\n${trailer}\n`),
    absent(`${line}\nunexpected transport error\n${trailer}\n`),
    absent(`${line}\ncommand terminated with exit code 2\n`),
    absent(`${line}\ncommand terminated with exit code 2\n`, 2),
    absent(`${line}\n${line}\n${trailer}\n`),
    absent(`prefix ${line}\n${trailer}\n`),
    { ...observed, timedOut: true }, { ...observed, missing: true },
    { ...observed, stdout: '{}' },
  ]) {
    const refused = fakeCluster({ describes: [bad] });
    refuse(() => createQualificationNamespace('dev', QNAME, opts(refused.run)), 'absence-ambiguous');
    assert.equal(refused.calls.create, 0, JSON.stringify(bad));
  }
});

test('strict create: describe transport throw before create refuses without create', () => {
  const { run, calls } = fakeCluster();
  const throwing = (c, a) => { if (a.includes('describe')) throw new Error('boom secret'); return run(c, a); };
  assert.throws(() => createQualificationNamespace('dev', QNAME, opts(throwing)),
    (e) => e.code === 'absence-unverified' && !/secret/.test(e.message));
  assert.equal(calls.create, 0);
});

test('strict create: target drift between describe and create refuses with no create', () => {
  let n = 0;
  const { run, calls } = fakeCluster({ describes: [absent()], uid: () => (++n >= 2 ? 'uid-2' : 'uid-1') });
  refuse(() => createQualificationNamespace('dev', QNAME, opts(run)), 'target-drift');
  assert.equal(calls.create, 0);
});

test('strict create: failed, timed-out or ambiguous create reports residual, no retry or adoption', () => {
  const failures = [
    { ok: false, status: 1, stdout: '', stderr: `Namespace ${QNAME} already exists`, timedOut: false, missing: false },
    { ok: false, status: null, stdout: '', stderr: '', timedOut: true, missing: false },
    { ok: false, status: null, stdout: '', stderr: '', timedOut: false, missing: true },
    { ok: true, status: 0, stdout: '', stderr: '', timedOut: true, missing: false },
    { ok: true, status: 3, stdout: '', stderr: '', timedOut: false, missing: false },
    undefined,
  ];
  for (const create of failures) {
    const { run, calls } = fakeCluster({ describes: [absent(), okRes(readyBody())], create: () => create });
    assert.throws(() => createQualificationNamespace('dev', QNAME, opts(run)),
      (e) => e.code === 'create-uncertain' && e.residualName === QNAME && e.message.includes(QNAME));
    assert.equal(calls.create, 1);
    assert.equal(calls.describe, 1, 'no describe-to-adopt after uncertain create');
  }
  const { run, calls } = fakeCluster({ describes: [absent()], create: () => { throw new Error('stderr secret'); } });
  assert.throws(() => createQualificationNamespace('dev', QNAME, opts(run)),
    (e) => e.code === 'create-uncertain' && e.residualName === QNAME && !/secret/.test(e.message));
  assert.equal(calls.create, 1);
});

test('strict create: post-create mismatches and drift refuse with residual and no retry', () => {
  const cases = {
    'wrong id': okRes(readyBody(QNAME, '')),
    'wrong retention': okRes(readyBody(QNAME, 'id', '259200s')),
    'wrong name': okRes(readyBody('offscreen-agent-poc-ffffffffffff')),
    'malformed': okRes('not json'),
    'failed describe': absent(),
    'timeout': { ok: false, status: null, stdout: '', stderr: '', timedOut: true, missing: false },
  };
  for (const [label, after] of Object.entries(cases)) {
    const { run, calls } = fakeCluster({ describes: [absent(), after] });
    assert.throws(() => createQualificationNamespace('dev', QNAME, opts(run)),
      (e) => e.code === 'verify-failed' && e.residualName === QNAME, label);
    assert.equal(calls.create, 1, label);
  }
  // drift after create (third target check)
  let reads = 0;
  const drifting = fakeCluster({ describes: [absent(), okRes(readyBody())], uid: () => (++reads >= 3 ? 'uid-2' : 'uid-1') });
  assert.throws(() => createQualificationNamespace('dev', QNAME, opts(drifting.run)),
    (e) => e.code === 'target-drift' && e.residualName === QNAME);
  assert.equal(drifting.calls.create, 1);
  // drift at the final recheck
  reads = 0;
  const final = fakeCluster({ describes: [absent(), okRes(readyBody())], uid: () => (++reads >= 4 ? 'uid-2' : 'uid-1') });
  assert.throws(() => createQualificationNamespace('dev', QNAME, opts(final.run)),
    (e) => e.code === 'target-drift' && e.residualName === QNAME);
});

test('admission assertion refuses forged, cloned, serialized and drifted objects', () => {
  const owner = fakeCluster({ describes: [absent(), okRes(readyBody())] });
  const admission = createQualificationNamespace('dev', QNAME, opts(owner.run));
  const run = () => assert.fail('forged admission must not run commands');
  for (const forged of [{ ...admission }, JSON.parse(JSON.stringify(admission)), Object.freeze({ ...admission }), null, undefined, 'x', Object.create(admission)]) {
    refuse(() => assertQualificationNamespaceAdmission(forged, { run }), 'admission-unrecognized');
  }
  const check = (cluster) => assertQualificationNamespaceAdmission(admission, { run: cluster.run });
  refuse(() => check(fakeCluster({ describes: [okRes(readyBody(QNAME, 'other-id'))] })), 'verify-failed');
  refuse(() => check(fakeCluster({ describes: [okRes(readyBody(QNAME, 'ns-id-1', '259200s'))] })), 'verify-failed');
  refuse(() => check(fakeCluster({ describes: [absent()] })), 'verify-failed');
  refuse(() => check(fakeCluster({ describes: [okRes(readyBody())], uid: () => 'uid-9' })), 'target-drift');
  refuse(() => check(fakeCluster({ describes: [okRes(readyBody())], port: DEV_API_PORT_RANGE.start + 1 })), 'target-drift');
  const ok = fakeCluster({ describes: [okRes(readyBody())] });
  assert.equal(check(ok), admission);
  assert.equal(ok.calls.create, 0);
});

test('ordinary describe/create behavior is unchanged by the strict route', () => {
  assert.equal(parseTemporalDescribe('NamespaceNotFound', 1).status, 'absent');
  assert.doesNotThrow(() => createTemporalNamespace('dev', 'offscreen-dev-1', 2, {
    run: (c, args) => { assert.ok(args.includes('2d')); return { ok: true, status: 0 }; },
  }));
});

// ---- strict registered-namespace observer (WR-E1-05 T03 / H03) ----
const OBS_NAME = 'offscreen-dev-1';
const OBS_ID = '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';
const obsBody = (info = {}, ttl = '86400s', cfg = 'config') => JSON.stringify({
  namespaceInfo: { id: OBS_ID, name: OBS_NAME, state: 'NAMESPACE_STATE_REGISTERED', ...info },
  [cfg]: { workflowExecutionRetentionTtl: ttl },
});
const obsRun = (result, calls = []) => (command, args, options) => { calls.push({ command, args, options }); return result; };
const ok = (stdout) => ({ ok: true, status: 0, stdout, stderr: '' });

test('strict observer accepts only exact registered name/id/retention via the bounded read-only admin describe', () => {
  const calls = [];
  const good = observeRegisteredDevNamespace(OBS_NAME, OBS_ID, { run: obsRun(ok(obsBody()), calls) });
  assert.deepEqual(good, { ok: true, namespace: OBS_NAME, id: OBS_ID, retentionSeconds: 86400 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'kubectl');
  assert.deepEqual(calls[0].args, ['--context', 'kind-offscreen-dev', '-n', 'offscreen-dev-temporal',
    'exec', 'deploy/temporal-admintools', '--', 'temporal', 'operator', 'namespace',
    'describe', '--namespace', OBS_NAME, '--output', 'json', '--address', 'temporal-frontend:7233']);
  assert.equal(calls[0].options.timeoutMs, 30_000);
  for (const state of [1, 'Registered', 'NAMESPACE_STATE_REGISTERED']) {
    assert.equal(observeRegisteredDevNamespace(OBS_NAME, OBS_ID, { run: obsRun(ok(obsBody({ state }))) }).ok, true);
  }
  const pascal = JSON.stringify({ NamespaceInfo: { Id: OBS_ID, Name: OBS_NAME, State: 'Registered' },
    Config: { WorkflowExecutionRetentionTtl: '86400s' } });
  assert.equal(observeRegisteredDevNamespace(OBS_NAME, OBS_ID, { run: obsRun(ok(pascal)) }).ok, true);
});

test('strict observer refuses missing/nonregistered state even with matching tuple, and every drift', () => {
  const noState = JSON.parse(obsBody());
  delete noState.namespaceInfo.state;
  const reason = (stdout, name = OBS_NAME, id = OBS_ID) => observeRegisteredDevNamespace(name, id, { run: obsRun(stdout) }).reason;
  assert.equal(reason(ok(JSON.stringify(noState))), 'not-registered');
  for (const state of [0, 2, 3, 4, 'NAMESPACE_STATE_UNSPECIFIED', 'NAMESPACE_STATE_DEPRECATED', 'Deleted', 'registered', null, '', 'Registered '])
    assert.equal(reason(ok(obsBody({ state }))), 'not-registered', String(state));
  assert.equal(reason(ok(obsBody({ id: '11111111-2222-4333-8444-555555555555' }))), 'identity-mismatch');
  assert.equal(reason(ok(obsBody({ name: 'offscreen-dev-2' }))), 'observation-failed');
  assert.equal(reason(ok(obsBody({}, '259200s'))), 'identity-mismatch');
  assert.equal(reason(ok(obsBody({ State: 'Deleted' }))), 'observation-failed');
  assert.equal(reason(ok(obsBody({ Id: '11111111-2222-4333-8444-555555555555' }))), 'observation-failed');
  assert.equal(reason(ok('not json')), 'observation-failed');
  assert.equal(reason({ ok: false, status: 1, stdout: '', stderr: 'NamespaceNotFound' }), 'observation-failed');
  assert.equal(reason({ ok: false, status: null, timedOut: true, stdout: '' }), 'observation-failed');
  assert.equal(reason({ ok: true, status: 0, missing: true, stdout: obsBody() }), 'observation-failed');
  assert.equal(observeRegisteredDevNamespace(OBS_NAME, OBS_ID, { run() { throw new Error('boom'); } }).reason, 'observation-failed');
  const raw = observeRegisteredDevNamespace(OBS_NAME, OBS_ID, { run: obsRun({ ok: false, status: 1, stderr: 'SECRET-DIAG' }) });
  assert.deepEqual(raw, { ok: false, reason: 'observation-failed' });
});

test('strict observer refuses invalid bindings before any command and never writes', () => {
  const run = () => assert.fail('invalid binding must not run commands');
  for (const [name, id] of [['default', OBS_ID], ['offscreen-agent-poc-aaaaaaaa', OBS_ID], ['--namespace', OBS_ID],
    [OBS_NAME, ''], [OBS_NAME, 'namespace-id'], [OBS_NAME, OBS_ID.toUpperCase()], [OBS_NAME, undefined], [undefined, OBS_ID]]) {
    assert.deepEqual(observeRegisteredDevNamespace(name, id, { run }), { ok: false, reason: 'invalid-binding' });
  }
  const verbs = [];
  observeRegisteredDevNamespace(OBS_NAME, OBS_ID, { run: (c, args) => { verbs.push(args[args.indexOf('namespace') + 1]); return ok(obsBody()); } });
  assert.deepEqual(verbs, ['describe']);
});
