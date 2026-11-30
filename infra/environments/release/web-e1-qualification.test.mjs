import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { API_COMPAT_RECEIPT_SCHEMA } from './edge-transition.mjs';
import {
  SYNTHETIC_CANARIES, apiCompatibilityGate, canaryVariants, detectCanaries, detectorControl, observeAdverseMarkers,
  observeRelease, scanLogCanaries, sendSyntheticCredentials, parseQualificationArgs, runQualification, validatePreparedSelection,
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
const MY_UID = typeof process.getuid === 'function' ? process.getuid() : 1000;
function fakeFs({ f, mode }, { dirMode = 0o700, uid = MY_UID, symlink = null, rootMode = 0o700, rootUid = uid, rootSymlink = false } = {}) {
  const made = [];
  return {
    uid, made,
    lstat: (p) => {
      if (p === ROOT) return { isSymbolicLink: () => rootSymlink, isDirectory: () => true, isFile: () => false, uid: rootUid, mode: rootMode };
      const isDir = p === DIR;
      return { isSymbolicLink: () => p === symlink, isDirectory: () => isDir, isFile: () => !isDir, uid, mode: isDir ? dirMode : mode, size: 100 };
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
  refuses(() => validate(files(), { symlink: DIR }), /symlink/);
  refuses(() => validate(files({ extra: { 'stray.txt': Buffer.from('x') } })), /unexpected entries/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, selectedFamilies: ['api', 'web'] }) })), /selectedFamilies/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, selectedFamilies: ['api'] }) })), /selectedFamilies/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, edgeApplySha256: D('f') }) })), /edge\.apply\.yaml/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, loaderReceiptsSha256: D('f') }) })), /loader-receipts/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, images: { ...s.images, web: { ref: 'registry/web:latest', digest: WEB_D } } }) })), /not bound/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, images: { ...s.images, api: { ref: API_REF, digest: D('9') } } }) })), /not bound/);
  refuses(() => validate(files({ mutate: (s) => ({ ...s, extra: 1 }) })), /unexpected fields/);
});

test('prepared parent root is validated like the child: wrong mode, foreign owner, symlink refuse; symlinked child refuses', () => {
  refuses(() => validate(files(), { rootMode: 0o755 }), /prepared root mode is not 0700/);
  refuses(() => validate(files(), { rootUid: MY_UID + 1 }), /prepared root has a foreign owner/);
  refuses(() => validate(files(), { rootSymlink: true }), /prepared root is a symlink/);
  refuses(() => validate(files(), { symlink: DIR }), /symlink/);
  assert.ok(validate(files(), { rootMode: 0o700 }).selection);
});
test('api receipt is read through the shared owner-private loader (mode, owner, symlink, JSON)', () => {
  const withReceipt = (extra) => files({ extra: { 'api-compat-receipt.json': Buffer.from(extra) } });
  assert.equal(validate(withReceipt(JSON.stringify({ schema: 'x' }))).apiReceipt.schema, 'x');
  refuses(() => validate(withReceipt('not json')), /api-compat-receipt\.json refused: receipt file is not valid JSON/);
  refuses(() => validate(files({ mode: 0o644, extra: { 'api-compat-receipt.json': Buffer.from('{}') } })), /mode/);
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
  assert.ok(seen.length > 0 && seen.every((a) => a[0] === '--context' && a[1] === CTX && (a.includes('get') || a.includes('logs'))));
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

// ---- item 4: adverse markers and log canaries ------------------------------------------------------------
const MARK = { 'x-offscreen-edge-route': 'game-api-e1' };
const PROTO = { 'x-offscreen-web-protocol': '1' };
// Healthy fake data plane for a legacy old web: direct API 401 (v1 with protocol), edge 401 with marker.
const goodProbe = (over = {}) => ({ target, path, headers }) => {
  const key = `${target}${path}`;
  if (key in over) return over[key];
  const v1 = path === '/api/web/v1/me'; const term = path.startsWith('/api/terminal-auth/');
  if (target === 'edge' && (v1 || term)) return { status: 401, headers: { ...MARK, ...(v1 ? PROTO : {}) } };
  if (target === 'direct-api' && (v1 || term)) return { status: 401, headers: v1 ? PROTO : {} };
  if (target === 'direct-web' && v1) return { status: 401, headers: {} };
  return { status: target === 'direct-web' && term ? 401 : 404, headers: {} };
};
test('adverse markers: healthy plane passes; wrong target, stale status and missing marker refuse through existing predicates (injected only)', () => {
  assert.deepEqual(observeAdverseMarkers({ probe: goodProbe() }), { pass: true, refusalCount: 0 });
  assert.equal(observeAdverseMarkers({ probe: goodProbe({ '/api/web/v1/me': undefined, 'edge/api/web/v1/me': { status: 401, headers: PROTO } }) }).pass, false, 'missing marker');
  assert.equal(observeAdverseMarkers({ probe: goodProbe({ 'edge/api/web/v1/me': { status: 200, headers: { ...MARK, ...PROTO } } }) }).pass, false, 'stale status');
  assert.equal(observeAdverseMarkers({ probe: goodProbe({ 'edge/api/edge-barrier-unknown': { status: 404, headers: MARK } }) }).pass, false, 'wrong target carries marker');
  assert.equal(observeAdverseMarkers({ probe: goodProbe({ 'direct-web/api/web/v1/me': { status: 401, headers: MARK } }) }).pass, false, 'old web carries marker');
  assert.deepEqual(observeAdverseMarkers({ probe: () => { throw new Error('down'); } }).pass, false);
});

test('synthetic canaries are nonsecret; credential sends use only the fixed synthetic values and require client refusals', () => {
  assert.match(SYNTHETIC_CANARIES.tag, /^v1\.player\.synthetic/);
  assert.match(SYNTHETIC_CANARIES.cookie, /synthetic-invalid/);
  const seen = [];
  const ok = sendSyntheticCredentials({ probe: (req) => { seen.push(req); return { status: 401, headers: {} }; } });
  assert.deepEqual(ok, { status: 'PASS', sends: 4, refused: 4 });
  assert.ok(seen.every((r) => r.headers.cookie === SYNTHETIC_CANARIES.cookie && r.headers['x-offscreen-owner'] === SYNTHETIC_CANARIES.tag && r.method === 'GET'));
  assert.ok(seen.some((r) => r.path.includes('/updates?ownerTag=')), 'SSE URL is covered');
  assert.equal(sendSyntheticCredentials({ probe: () => ({ status: 200, headers: {} }) }).status, 'FAIL', 'authorized response is a failure');
  assert.equal(sendSyntheticCredentials({ probe: () => { throw new Error('down'); } }).status, 'FAIL', 'transport failure is not a refusal');
  assert.equal(sendSyntheticCredentials({}).status, 'FAIL');
  assert.ok(!JSON.stringify(ok).includes(SYNTHETIC_CANARIES.tag), 'sanitized result retains no canary');
});
test('detector control: injected canary raw/encoded/base64 detected, clean buffer not, broken detector FAILs', () => {
  assert.equal(detectorControl(), 'PASS');
  for (const v of Object.values(SYNTHETIC_CANARIES)) {
    assert.ok(detectCanaries(`x ${v} y`)); assert.ok(detectCanaries(encodeURIComponent(v))); assert.ok(detectCanaries(Buffer.from(v).toString('base64')));
  }
  assert.equal(detectCanaries('clean'), false);
  assert.ok(canaryVariants().length >= 4);
  assert.equal(detectorControl(() => false), 'FAIL');
  assert.equal(detectorControl(() => true), 'FAIL');
});

const deployJson = { spec: { selector: { matchLabels: { app: 'x' } } } };
const podsJson = (n, cs = ['c']) => ({ items: Array.from({ length: n }, (_, i) => ({ metadata: { name: `p${i}` }, spec: { containers: cs.map((name) => ({ name })) } })) });
function logRun({ logs = () => 'clean', pods = podsJson(1), seen = [] } = {}) {
  return (cmd, a) => {
    seen.push(a);
    if (a.includes('logs')) { const out = logs(a); return out === null ? { ok: false, status: 1, stdout: '', stderr: 'boom' } : { ok: true, status: 0, stdout: out, stderr: '' }; }
    return { ok: true, status: 0, stdout: JSON.stringify(a.includes('deployment') ? deployJson : pods), stderr: '' };
  };
}
const SINCE = '2026-11-30T10:00:00Z';
test('log scan: clean logs PASS with exact deployment commands; sanitized output holds no canary or log text', () => {
  const seen = [];
  const r = scanLogCanaries({ run: logRun({ seen, logs: () => 'SECRET-LOG-LINE-TEXT' }), sinceUtc: SINCE });
  assert.deepEqual({ ...r }, { podCount: 2, containerCount: 2, bytesScanned: 40, detectorControl: 'PASS', leaked: false, readable: true, pass: true });
  const logCmds = seen.filter((a) => a.includes('logs'));
  assert.deepEqual(logCmds[0], ['--context', CTX, '-n', 'lab-edge', 'logs', 'deployment/game-api', `--since-time=${SINCE}`, '--limit-bytes=1048576']);
  assert.equal(logCmds[1][3], 'gateway-system'); assert.equal(logCmds[1][5], 'deployment/lab-gateway-traefik');
  const text = JSON.stringify(r);
  assert.ok(!text.includes('SECRET-LOG-LINE') && !detectCanaries(text));
});
test('log scan: multiple pods/containers iterate each; leaked raw, encoded and base64 canaries are detected', () => {
  const seen = [];
  const ok = scanLogCanaries({ run: logRun({ seen, pods: podsJson(2, ['a', 'b']) }), sinceUtc: SINCE });
  assert.equal(ok.podCount, 4); assert.equal(ok.containerCount, 8);
  assert.equal(seen.filter((a) => a.includes('logs') && a.includes('-c')).length, 8);
  const v = SYNTHETIC_CANARIES.tag;
  for (const leak of [`a ${v} b`, `GET /?t=${encodeURIComponent(v)}`, Buffer.from(SYNTHETIC_CANARIES.cookie).toString('base64')]) {
    const r = scanLogCanaries({ run: logRun({ logs: () => leak }), sinceUtc: SINCE });
    assert.equal(r.leaked, true); assert.equal(r.pass, false);
    assert.ok(!JSON.stringify(r).includes(v));
  }
});
test('log scan: unreadable, missing pods, bad timestamp or failed control is never PASS', () => {
  assert.equal(scanLogCanaries({ run: logRun({ logs: () => null }), sinceUtc: SINCE }).pass, false);
  assert.equal(scanLogCanaries({ run: logRun({ pods: { items: [] } }), sinceUtc: SINCE }).pass, false);
  assert.equal(scanLogCanaries({ run: () => { throw new Error('x'); }, sinceUtc: SINCE }).pass, false);
  assert.equal(scanLogCanaries({ run: logRun(), sinceUtc: 'yesterday' }).pass, false);
  const r = scanLogCanaries({ run: logRun(), sinceUtc: SINCE, detector: () => false });
  assert.equal(r.detectorControl, 'FAIL'); assert.equal(r.pass, false);
});
test('observe issues only get/logs, with the recorded UTC, and reports sanitized log canary results', () => {
  const seen = [];
  const exec = (cmd, a) => {
    seen.push(a);
    if (a.includes('logs')) return { ok: true, status: 0, stdout: 'plain', stderr: '' };
    return { ok: true, status: 0, stdout: JSON.stringify(a.includes('deployment') && a.includes('-n') ? deployJson : podsJson(1)), stderr: '' };
  };
  const out = runQualification(['--context', CTX, '--scenario', 'observe'], { exec, probe: goodProbe(), sinceUtc: () => SINCE });
  assert.equal(out.report.logCanary.detectorControl, 'PASS'); assert.equal(out.report.logCanary.leaked, false);
  assert.deepEqual(out.report.syntheticCredentialSends, { status: 'PASS', sends: 4, refused: 4 });
  assert.equal(out.report.pass, false);
  const verbs = seen.map((a) => { const r = a.slice(2); while (r[0] === '-n') r.splice(0, 2); return r[0]; });
  assert.ok(verbs.every((v) => v === 'get' || v === 'logs')); assert.ok(verbs.includes('logs'));
  assert.ok(seen.filter((a) => a.includes('logs')).every((a) => a.includes(`--since-time=${SINCE}`)));
  assert.ok(!JSON.stringify(out.report).includes('plain'));
});
