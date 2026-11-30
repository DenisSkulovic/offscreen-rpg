import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { API_COMPAT_RECEIPT_SCHEMA } from './edge-transition.mjs';
import {
  apiCompatibilityGate, observeRelease, parseQualificationArgs, runQualification, validatePreparedSelection,
} from './web-e1-qualification.mjs';

const CTX = 'kind-offscreen-release';
const HOME = '/home/u';
const ROOT = `${HOME}/.local/state/offscreen/next-e1-edge`;
const DIR = `${ROOT}/prep1`;
const SHA = 'a'.repeat(40);
const D = (c) => `sha256:${c.repeat(64)}`;
const sha = (b) => `sha256:${createHash('sha256').update(b).digest('hex')}`;
const WEB_D = D('1'); const API_D = D('2'); const OLD_D = D('3');
const WEB_REF = `registry/web@${WEB_D}`; const API_REF = `registry/api@${API_D}`;

function files({ families = ['web', 'api'], mutate = (x) => x, extra = {}, mode = 0o600 } = {}) {
  const receipts = {};
  if (families.includes('web')) receipts.web = JSON.stringify({ ref: WEB_REF, digest: WEB_D });
  if (families.includes('api')) receipts.api = JSON.stringify({ ref: API_REF, digest: API_D });
  const meta = (name) => ({ name, namespace: 'lab-edge', labels: { app: name, 'offscreen.rpg/lab': 'disposable' } });
  const docs = [{ kind: 'Namespace', metadata: { name: 'lab-edge' } }];
  for (const [fam, name] of [['api', 'game-api'], ['web', 'game-web']]) {
    if (!families.includes(fam)) continue;
    docs.push({ kind: 'Service', metadata: meta(name), spec: { selector: { app: name }, ports: [{ port: 3000 }] } });
    docs.push({ kind: 'Deployment', metadata: meta(name), spec: { replicas: 1, selector: { matchLabels: { app: name } }, template: { metadata: { annotations: { 'offscreen.rpg/deployment-image-id': fam === 'web' ? WEB_D : API_D } }, spec: { containers: [{ name: fam, image: 'x' }] } } } });
  }
  const apply = Buffer.from(`${docs.map((d) => JSON.stringify(d)).join('\n')}\n`);
  const rbytes = Buffer.from(JSON.stringify(receipts));
  const images = {};
  if (families.includes('web')) images.web = { ref: WEB_REF, digest: WEB_D };
  if (families.includes('api')) images.api = { ref: API_REF, digest: API_D };
  const selection = mutate({ sourceSha: SHA, selectedFamilies: families, edgeApplySha256: sha(apply), loaderReceiptsSha256: sha(rbytes), images });
  const f = { 'selection.json': Buffer.from(JSON.stringify(selection)), 'edge.apply.yaml': apply, 'loader-receipts.json': rbytes, ...extra };
  return { f, mode };
}
function fakeFs({ f, mode }, { dirMode = 0o700, uid = 1000, symlink = null } = {}) {
  const made = [];
  return {
    uid, made,
    lstat: (p) => {
      const isDir = p === DIR;
      return { isSymbolicLink: () => p === symlink, isDirectory: () => isDir, isFile: () => !isDir, uid, mode: isDir ? dirMode : mode };
    },
    readdir: () => Object.keys(f),
    readFile: (p) => f[p.slice(DIR.length + 1)],
    mkdir: (p) => made.push(p),
  };
}
const validate = (bundle, opts = {}, head = SHA, dir = DIR) => validatePreparedSelection({ dir, home: HOME, headSha: head, fs: fakeFs(bundle, opts) });
const refuses = (fn, re) => assert.throws(fn, (e) => e.edgeRefusal === true && re.test(e.message));

test('parser accepts exact observe/warm/cold grammar', () => {
  assert.deepEqual(parseQualificationArgs(['--context', CTX, '--scenario', 'observe']), { context: CTX, scenario: 'observe' });
  assert.deepEqual(parseQualificationArgs(['--context', CTX, '--scenario', 'warm-restore', '--confirm-disposable', CTX, '--prepared-dir', DIR]),
    { context: CTX, scenario: 'warm-restore', preparedDir: DIR });
});
test('parser refuses wrong context, scenario, missing authorization, observe with mutation flags, unknown and duplicate flags', () => {
  const bad = [
    ['--context', 'kind-other', '--scenario', 'observe'],
    ['--scenario', 'observe'],
    ['--context', CTX, '--scenario', 'deploy'],
    ['--context', CTX, '--scenario', 'warm-restore', '--prepared-dir', DIR],
    ['--context', CTX, '--scenario', 'cold-refusal', '--confirm-disposable', 'kind-other', '--prepared-dir', DIR],
    ['--context', CTX, '--scenario', 'cold-refusal', '--confirm-disposable', CTX],
    ['--context', CTX, '--scenario', 'observe', '--confirm-disposable', CTX],
    ['--context', CTX, '--scenario', 'observe', '--prepared-dir', DIR],
    ['--context', CTX, '--scenario', 'observe', '--force', 'x'],
    ['--context', CTX, '--context', CTX, '--scenario', 'observe'],
    ['--context', CTX, '--scenario'],
  ];
  for (const argv of bad) assert.throws(() => parseQualificationArgs(argv), (e) => e.edgeRefusal === true, argv.join(' '));
});

test('valid selection (web+api and web-only) is accepted and bound to receipts', () => {
  const both = validate(files());
  assert.deepEqual([...both.selectedFamilies], ['web', 'api']);
  assert.equal(both.loaderReceipts.web.digest, WEB_D);
  const webOnly = validate(files({ families: ['web'] }));
  assert.deepEqual([...webOnly.selectedFamilies], ['web']);
  assert.equal(webOnly.loaderReceipts.api, undefined);
});
test('stale, foreign, tampered or loosely-held selection refuses', () => {
  refuses(() => validate(files(), {}, 'b'.repeat(40)), /stale/);
  refuses(() => validate(files(), {}, SHA, `${HOME}/elsewhere/prep1`), /direct child/);
  refuses(() => validate(files(), {}, SHA, `${ROOT}/../prep1`), /direct child/);
  refuses(() => validate(files(), { dirMode: 0o755 }), /mode/);
  refuses(() => validate(files({ mode: 0o644 })), /mode/);
  refuses(() => validate(files(), { uid: 1000, symlink: DIR }), /symlink/);
  refuses(() => validate(files({ extra: { 'stray.txt': Buffer.from('x') } })), /unexpected entries/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, selectedFamilies: ['api', 'web'] }) })), /selectedFamilies/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, selectedFamilies: ['api'] }) })), /selectedFamilies/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, edgeApplySha256: D('f') }) })), /edge\.apply\.yaml/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, loaderReceiptsSha256: D('f') }) })), /loader-receipts/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, images: { ...s.images, web: { ref: 'registry/web:latest', digest: WEB_D } } }) })), /not bound/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, images: { ...s.images, api: { ref: API_REF, digest: D('9') } } }) })), /not bound/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, extra: 1 }) })), /unexpected fields/);
});

const receipt = (over = {}) => ({
  schema: API_COMPAT_RECEIPT_SCHEMA, ownerApproved: true,
  candidate: { sourceSha: SHA, runtimeRef: API_REF, loaderDigest: API_D },
  g02: { result: 'PASS', native: true, evidenceDigest: D('e'), sourceSha: SHA },
  provenance: { artifactDigest: API_D, sourceSha: SHA }, ...over,
});
const gate = (apiReceipt, families = ['web', 'api'], webPresent = true) => apiCompatibilityGate({
  selectedFamilies: new Set(families), webPresent, apiReceipt, sourceSha: SHA, loaderReceipts: { api: { ref: API_REF, digest: API_D } },
});
test('B4 receipt gate: absent, stale and mismatched refuse; adding web does not bypass; web-only needs none; valid passes', () => {
  assert.equal(gate(null).ok, false);
  assert.equal(gate(null, ['web', 'api']).ok, false, 'web in the selection is not a bypass');
  assert.equal(gate(receipt({ candidate: { sourceSha: 'c'.repeat(40), runtimeRef: API_REF, loaderDigest: API_D } })).ok, false);
  assert.equal(gate(receipt({ candidate: { sourceSha: SHA, runtimeRef: API_REF, loaderDigest: D('7') } })).ok, false);
  assert.equal(gate(receipt({ g02: { result: 'PASS', native: false, evidenceDigest: D('e'), sourceSha: SHA } })).ok, false);
  assert.equal(gate(receipt({ ownerApproved: false })).ok, false);
  assert.equal(gate(null, ['web']).ok, true, 'web-only never installs API');
  assert.equal(gate(null, ['web', 'api'], false).ok, true, 'no serving web: cold/new admission unaffected');
  assert.equal(gate(receipt()).ok, true);
});

// ---- scenario harness -------------------------------------------------------------------------------------
const present = (value) => ({ state: 'present', value });
const absent = { state: 'absent', value: null };
const dep = (uid, replicas, digest) => present({ metadata: { uid, resourceVersion: '1' }, spec: { replicas, template: { metadata: { annotations: { 'offscreen.rpg/deployment-image-id': digest } } } } });
const svc = present({ metadata: { uid: 's1', resourceVersion: '1' }, spec: { selector: { app: 'game-web' }, ports: [{ port: 3000 }] } });
function harness({ scenario, observations, engine, fsOpts = {}, bundle = files({ families: ['web'] }), receiptFile = null }) {
  const calls = []; const seq = [...observations];
  const b = receiptFile ? { ...bundle, f: { ...bundle.f, 'api-compat-receipt.json': Buffer.from(JSON.stringify(receiptFile)) } } : bundle;
  const fs = fakeFs(b, fsOpts);
  const base = {
    run: () => ({ ok: true }),
    createObject: (d) => { calls.push(['create', d.kind]); return { ok: true }; },
    applyObject: (d) => { calls.push(['apply', d.kind]); return { ok: true }; },
    patchObject: () => { calls.push(['patch']); return { ok: true }; },
  };
  const argv = ['--context', CTX, '--scenario', scenario, '--confirm-disposable', CTX, '--prepared-dir', DIR];
  const out = runQualification(argv, {
    home: HOME, fs, headSha: () => SHA, now: () => 'T1', readRoute: () => ({ kind: 'HTTPRoute' }),
    createDeps: (o) => { calls.push(['deps', o.apiCompatibilityReceipt ? 'receipt' : 'no-receipt']); return base; },
    runEngine: (input, deps) => engine(input, deps, calls),
    observe: () => seq.shift(),
  });
  return { out, calls };
}

const obs = (deployment, service, { pods = [], slices = [] } = {}) => ({
  deployment, service, hpas: present({ items: [] }), route: present({}), slices: present({ items: slices }), pods: present({ items: pods }),
});
const OLD = obs(dep('d-old', 2, OLD_D), svc);
const COLD = obs(absent, absent);
const warmEngine = (restored = true) => (input, deps, calls) => {
  const verdict = deps.postSwitchVerify({});
  calls.push(['post-switch', verdict.ok]);
  return { status: restored ? 'restored' : 'stopped', ok: false, reasons: [verdict.refusals?.[0]], trace: [] };
};

test('warm: injected failure fires only after the engine reached post-switch verification, restoration proven by identical custody', () => {
  const { out, calls } = harness({ scenario: 'warm-restore', observations: [OLD, OLD], engine: warmEngine() });
  assert.equal(out.report.pass, true, JSON.stringify(out.report));
  assert.equal(out.report.injectedAfterActualVerification, true);
  assert.deepEqual(calls.filter((c) => ['create', 'apply', 'patch'].includes(c[0])), [], 'harness itself writes nothing, incl. no warm Service/template/replica write');
  assert.deepEqual(calls.find((c) => c[0] === 'post-switch'), ['post-switch', false]);
});
test('warm: unknown or partial restoration is never PASS', () => {
  assert.equal(harness({ scenario: 'warm-restore', observations: [OLD, OLD], engine: warmEngine(false) }).out.report.pass, false);
  const changed = obs(dep('d-old', 3, OLD_D), svc);
  assert.equal(harness({ scenario: 'warm-restore', observations: [OLD, changed], engine: warmEngine() }).out.report.pass, false);
  const newUid = obs(dep('d-new', 2, OLD_D), svc);
  assert.equal(harness({ scenario: 'warm-restore', observations: [OLD, newUid], engine: warmEngine() }).out.report.pass, false);
  const unreadable = { ...OLD, pods: { state: 'unreadable', value: null } };
  assert.equal(harness({ scenario: 'warm-restore', observations: [OLD, unreadable], engine: warmEngine() }).out.report.pass, false);
});
test('warm: a real engine failure before injection is not reported as the intentional failure', () => {
  const engine = (input, deps) => ({ status: 'restored', ok: false, reasons: ['real failure'], trace: [] });
  const r = harness({ scenario: 'warm-restore', observations: [OLD, OLD], engine }).out.report;
  assert.equal(r.pass, false);
  assert.match(r.reasons.join(), /never fired/);
});
test('warm preconditions: candidate already serving, no old web, or unreadable state refuse before the engine', () => {
  const same = obs(dep('d-old', 2, WEB_D), svc);
  for (const o of [same, COLD, { ...OLD, service: { state: 'unreadable', value: null } }]) {
    const { out, calls } = harness({ scenario: 'warm-restore', observations: [o], engine: () => assert.fail('engine must not run') });
    assert.equal(out.code, 1); assert.equal(out.report.pass, false);
    assert.equal(calls.filter((c) => c[0] !== 'deps').length, 0);
  }
});
test('warm with API selected under serving web: absent or mismatched receipt refuses before the engine', () => {
  for (const rf of [null, receipt({ candidate: { sourceSha: 'c'.repeat(40), runtimeRef: API_REF, loaderDigest: API_D } })]) {
    const { out } = harness({ scenario: 'warm-restore', observations: [OLD], bundle: files(), receiptFile: rf, engine: () => assert.fail('engine must not run') });
    assert.equal(out.report.pass, false);
    assert.match(out.report.reasons.join(), /API replacement unavailable/);
  }
  const ok = harness({ scenario: 'warm-restore', observations: [OLD, OLD], bundle: files(), receiptFile: receipt(), engine: warmEngine() });
  assert.equal(ok.out.report.pass, true);
  assert.ok(ok.calls.some((c) => c[0] === 'deps' && c[1] === 'receipt'), 'owner-private receipt is handed to the adapter, never fabricated');
  const none = harness({ scenario: 'warm-restore', observations: [OLD, OLD], bundle: files({ families: ['web'] }), engine: warmEngine() });
  assert.equal(none.out.report.pass, true, 'web-only needs no API receipt');
});

const coldEngine = (input, deps, calls) => {
  const res = deps.createObject({ kind: 'Service', metadata: { name: 'game-web' } });
  const blocked = deps.createObject({ kind: 'Deployment', metadata: { name: 'game-web' } });
  calls.push(['blocked', blocked.ok]);
  return { status: 'parked', ok: false, reasons: [blocked.reason], trace: [], res };
};
test('cold: Service create allowed, Deployment create refused at the gate, zero web deployment/pods/endpoints', () => {
  const { out, calls } = harness({ scenario: 'cold-refusal', observations: [COLD, obs(absent, svc)], bundle: files({ families: ['web'] }), engine: coldEngine });
  assert.equal(out.report.pass, true, JSON.stringify(out.report));
  assert.deepEqual(calls.filter((c) => c[0] === 'create'), [['create', 'Service']], 'Deployment create never reaches the cluster');
  assert.deepEqual(calls.find((c) => c[0] === 'blocked'), ['blocked', false]);
});
test('cold: any surviving web Deployment, pod or endpoint is not PASS; live web refuses fabrication of absence', () => {
  const bundle = files({ families: ['web'] });
  assert.equal(harness({ scenario: 'cold-refusal', observations: [COLD, OLD], bundle, engine: coldEngine }).out.report.pass, false);
  assert.equal(harness({ scenario: 'cold-refusal', observations: [COLD, obs(absent, svc, { pods: [{}] })], bundle, engine: coldEngine }).out.report.pass, false);
  assert.equal(harness({ scenario: 'cold-refusal', observations: [COLD, obs(absent, svc, { slices: [{ endpoints: [{}] }] })], bundle, engine: coldEngine }).out.report.pass, false);
  const { out } = harness({ scenario: 'cold-refusal', observations: [OLD], bundle, engine: () => assert.fail('engine must not run') });
  assert.match(out.report.reasons.join(), /explicitly absent/);
});

test('observe is read-only: only get is permitted, writes refuse, no prepared dir, never PASS', () => {
  const seen = [];
  const exec = (cmd, args) => { seen.push(args); return { ok: true, status: 0, stdout: JSON.stringify({ items: [] }), stderr: '' }; };
  const out = runQualification(['--context', CTX, '--scenario', 'observe'], { exec, probe: () => ({ status: 401, headers: {} }) });
  assert.equal(out.report.status, 'observed'); assert.equal(out.report.pass, false);
  assert.ok(seen.length > 0 && seen.every((a) => a[0] === '--context' && a[1] === CTX && a.includes('get')));
  assert.ok(!seen.flat().some((x) => ['apply', 'create', 'patch', 'delete'].includes(x)));
  assert.equal(runQualification(['--context', 'other', '--scenario', 'observe'], { exec }).code, 2);
  assert.equal(observeRelease({ run: () => ({ ok: false, status: 1, stdout: '', stderr: 'x' }), probe: () => { throw new Error('down'); } }).readable, false);
});
test('stale selection refuses through the CLI before any dependency is built; no live permission implied by arguments alone', () => {
  const calls = [];
  const out = runQualification(['--context', CTX, '--scenario', 'warm-restore', '--confirm-disposable', CTX, '--prepared-dir', DIR], {
    home: HOME, fs: fakeFs(files()), headSha: () => 'b'.repeat(40), createDeps: () => { calls.push('deps'); return {}; },
  });
  assert.equal(out.code, 1); assert.deepEqual(calls, []); assert.equal(out.report.pass, false);
});
