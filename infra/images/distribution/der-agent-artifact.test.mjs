import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ensureAgentArtifact,
  readAgentBundleEvidence,
  verifyAdmittedAgentImage,
} from './kind-image-loader.mjs';

const hex = (c) => `sha256:${c.repeat(64)}`;
const CONFIG = hex('a');
const MANIFEST = hex('c');
const TARGET = hex('e');
const OTHER_TARGET = hex('f');
const FP = 'a1'.repeat(32);
const REF = `offscreen-dev-workspace:agent-${FP}`;
const CTR = `docker.io/library/${REF}`;
const CP = 'offscreen-dev-control-plane';
const WK = 'offscreen-dev-worker';
const SHA = '9'.repeat(64);

const receipt = () => ({
  format: 1,
  bundleSha256: SHA,
  bundleBytes: 1234,
  workflowsPath: 'workloads/storyteller/workflow.js',
  pins: { ai: '7.0.183', zod: '4.6.7' },
  resolved: { ai: 'node_modules/.pnpm/ai@7.0.183/node_modules/ai' },
  pluginSnapshot: '1.2.3(peer@1)',
});
const evidence = (over = {}) => ({
  sha: SHA,
  bytes: 1234,
  computed: receipt(),
  stored: receipt(),
  ...over,
});
const ok = (stdout = '') => ({ status: 0, stdout, stderr: '', signal: null });
const fail = () => ({ status: 1, stdout: '', stderr: 'x', signal: null });

/**
 * Fake docker/kind. `ids` is a list of successive host image IDs (last repeats).
 */
function fake({
  label = FP,
  ids = [TARGET],
  ev = evidence(),
  runResult,
  nodes = { [CP]: TARGET, [WK]: TARGET },
  inventory = [CP, WK],
  configs = {},
} = {}) {
  const calls = [];
  let idCalls = 0;
  const run = (command, args, options) => {
    calls.push({ command, args: [...args], options });
    if (command === 'kind' && args[0] === 'get') return ok(inventory.join('\n') + '\n');
    if (command === 'kind') return fail();
    if (args[0] === 'inspect' && args[2]?.includes('io.x-k8s.kind.cluster')) return ok('offscreen-dev\n');
    if (args[0] === 'image' && args[1] === 'inspect' && args[3]?.includes('offscreen.fingerprint')) return ok(`${label}\n`);
    if (args[0] === 'image' && args[1] === 'inspect') {
      const id = ids[Math.min(idCalls, ids.length - 1)];
      idCalls += 1;
      return ok(`${id}\n`);
    }
    if (args[0] === 'run') {
      if (runResult) return runResult;
      return ok(typeof ev === 'string' ? ev : JSON.stringify(ev));
    }
    if (args[0] === 'exec' && args.at(-1) === 'ls') {
      const target = nodes[args[1]];
      return ok(target ? `${CTR} ${CTR} ${target} \n` : '');
    }
    if (args[0] === 'exec' && args.includes('get')) {
      const digest = args.at(-1);
      const cfg = configs[digest] ?? CONFIG;
      return ok(JSON.stringify({
        mediaType: 'application/vnd.oci.image.manifest.v1+json',
        config: { digest: cfg },
      }));
    }
    return fail();
  };
  return { run, calls };
}
const evidenceArgs = (run, extra = {}) => ({ ref: REF, expectedDigest: TARGET, run, ...extra });
const withEv = (mutate) => {
  const ev = evidence();
  mutate(ev);
  return fake({ ev });
};
const runCall = (calls) => calls.find((c) => c.args[0] === 'run');
const binding = (over = {}) => ({
  ref: REF,
  fingerprint: FP,
  digest: TARGET,
  nodes: {
    [CP]: { targetDigest: TARGET, manifestDigest: TARGET, configId: CONFIG },
    [WK]: { targetDigest: TARGET, manifestDigest: TARGET, configId: CONFIG },
  },
  ...over,
});

// ---- readAgentBundleEvidence ----

test('evidence: label and ID inspected before and after, run by immutable ID with locked flags', () => {
  const { run, calls } = fake();
  const out = readAgentBundleEvidence(evidenceArgs(run));
  assert.deepEqual(out, {
    bundleSha256: SHA,
    bundleBytes: 1234,
    pins: { ai: '7.0.183', zod: '4.6.7' },
    pluginSnapshot: '1.2.3(peer@1)',
  });
  const kinds = calls.map((c) => (c.args[0] === 'run' ? 'run' : c.args[3]?.includes('fingerprint') ? 'label' : 'id'));
  assert.deepEqual(kinds, ['label', 'id', 'run', 'label', 'id']);
  const call = runCall(calls);
  assert.deepEqual(call.args.slice(0, 11), [
    'run', '--rm', '--pull', 'never', '--network', 'none', '--read-only',
    '--entrypoint', 'node', TARGET, '--input-type=module',
  ]);
  assert.equal(call.args[11], '-e');
  assert.ok(!call.args.includes(REF), 'mutable tag must not be run');
  assert.ok(!call.args.some((a) => ['-v', '--volume', '--mount', '--env', '--env-file', '--privileged'].includes(a)));
  assert.ok(!call.args.some((a) => /docker\.sock|OPENAI|ANTHROPIC/i.test(a)));
  assert.equal(call.options.timeout, 60_000);
  assert.ok(call.options.maxBuffer > 0);
  const script = call.args[12];
  assert.match(script, /\/app\/apps\/agent-worker\/dist\/build-bundle\.js/);
  assert.match(script, /resolveComposition\(f\)/);
  assert.match(script, /assertComposition/);
  assert.match(script, /assertLockfileComposition\(r\('\/app\/pnpm-lock\.yaml'/);
  assert.match(script, /buildReceipt/);
  assert.match(script, /workloads\/storyteller\/workflow\.js/);
  assert.doesNotMatch(script, /buildBundle|compileBundle/);
});

test('evidence: output is sanitized to four fields, no resolved paths', () => {
  const out = readAgentBundleEvidence(evidenceArgs(fake().run));
  assert.deepEqual(Object.keys(out).sort(), ['bundleBytes', 'bundleSha256', 'pins', 'pluginSnapshot']);
  assert.ok(!JSON.stringify(out).includes('node_modules'));
});

test('evidence: malformed ref and digest refuse without any command', () => {
  const { run, calls } = fake();
  assert.throws(() => readAgentBundleEvidence({ ref: 'offscreen-dev-workspace:union-0123456789abcdef', expectedDigest: TARGET, run }), /not an exact agent ref/);
  assert.throws(() => readAgentBundleEvidence({ ref: REF, expectedDigest: 'sha256:short', run }), /malformed expected digest/);
  assert.throws(() => readAgentBundleEvidence({ ref: REF, run }), /malformed expected digest/);
  assert.equal(calls.length, 0);
});

test('evidence: label or ID mismatch before the run refuses with no container', () => {
  for (const [opts, pattern] of [
    [{ label: 'b'.repeat(64) }, /label mismatch/],
    [{ ids: [OTHER_TARGET] }, /expected digest does not match/],
  ]) {
    const { run, calls } = fake(opts);
    assert.throws(() => readAgentBundleEvidence(evidenceArgs(run)), pattern);
    assert.equal(runCall(calls), undefined);
  }
});

test('evidence: mutable tag retargeted during the read refuses (post inspect)', () => {
  const { run, calls } = fake({ ids: [TARGET, OTHER_TARGET] });
  assert.throws(() => readAgentBundleEvidence(evidenceArgs(run)), /expected digest does not match/);
  assert.ok(runCall(calls));
});

test('evidence: nonzero, timeout, signal, empty, malformed, truncated and oversize output refuse', () => {
  const good = JSON.stringify(evidence());
  const cases = [
    [fail(), /unreadable/],
    [{ status: null, stdout: '', stderr: '', signal: 'SIGTERM' }, /unreadable/],
    [{ status: 0, stdout: good, stderr: '', signal: 'SIGKILL' }, /unreadable/],
    [ok(''), /malformed/],
    [ok('not json'), /malformed/],
    [ok(good.slice(0, good.length - 10)), /malformed/],
    [ok(' '.repeat(262_145) + good), /malformed/],
    [ok('[]'), /malformed/],
    [ok(JSON.stringify({ ...evidence(), extra: 1 })), /malformed/],
  ];
  for (const [runResult, pattern] of cases) {
    assert.throws(() => readAgentBundleEvidence(evidenceArgs(fake({ runResult }).run)), pattern);
  }
});

test('evidence: recomputed hash, bytes and every receipt field must match the stored receipt', () => {
  const ok1 = readAgentBundleEvidence(evidenceArgs(fake().run));
  assert.equal(ok1.bundleSha256, SHA);
  const cases = {
    'actual sha differs from stored': [(e) => { e.sha = '8'.repeat(64); }, /hash mismatch/],
    'stored hash wrong': [(e) => { e.stored.bundleSha256 = '8'.repeat(64); }, /hash mismatch/],
    'computed hash wrong': [(e) => { e.computed.bundleSha256 = '8'.repeat(64); }, /hash mismatch/],
    'actual length differs': [(e) => { e.bytes = 99; }, /length mismatch/],
    'stored length wrong': [(e) => { e.stored.bundleBytes = 99; }, /length mismatch/],
    'non-integer length': [(e) => { e.bytes = 1.5; }, /length malformed/],
    'malformed sha': [(e) => { e.sha = 'zz'; }, /hash malformed/],
    'wrong path': [(e) => { e.stored.workflowsPath = 'other.js'; }, /fields mismatch/],
    'computed wrong path': [(e) => { e.computed.workflowsPath = 'other.js'; e.stored.workflowsPath = 'other.js'; }, /malformed/],
    'wrong format': [(e) => { e.stored.format = 2; }, /fields mismatch/],
    'wrong pin': [(e) => { e.stored.pins.ai = '7.0.1'; }, /fields mismatch/],
    'omitted pin': [(e) => { delete e.stored.pins.zod; }, /fields mismatch/],
    'extra pin': [(e) => { e.stored.pins.extra = '1.0.0'; }, /fields mismatch/],
    'wrong peer suffix': [(e) => { e.stored.pluginSnapshot = '1.2.3(peer@2)'; }, /fields mismatch/],
    'wrong resolved root': [(e) => { e.stored.resolved.ai = 'elsewhere/ai'; }, /fields mismatch/],
    'omitted resolved': [(e) => { delete e.stored.resolved.ai; }, /fields mismatch/],
    'missing stored key': [(e) => { delete e.stored.resolved; }, /fields mismatch/],
    'extra stored key': [(e) => { e.stored.extra = true; }, /fields mismatch/],
    'missing computed key': [(e) => { delete e.computed.pluginSnapshot; }, /fields mismatch/],
    'empty computed pins': [(e) => { e.computed.pins = {}; e.stored.pins = {}; }, /malformed/],
    'non-string pin': [(e) => { e.computed.pins.ai = 7; e.stored.pins.ai = 7; }, /malformed/],
  };
  for (const [name, [mutate, pattern]] of Object.entries(cases)) {
    const { run } = withEv(mutate);
    assert.throws(() => readAgentBundleEvidence(evidenceArgs(run)), pattern, name);
  }
});

test('evidence: pins that differ only in object key order still compare equal structurally', () => {
  const ev = evidence();
  ev.stored.pins = { zod: '4.6.7', ai: '7.0.183' };
  assert.equal(readAgentBundleEvidence(evidenceArgs(fake({ ev }).run)).bundleSha256, SHA);
});

// ---- ensureAgentArtifact keeps the five-field binding ----

test('ensureAgentArtifact returns the unchanged five-field binding using only bundleSha256', () => {
  const { run, calls } = fake({ nodes: { [CP]: TARGET, [WK]: TARGET } });
  const result = ensureAgentArtifact({ ref: REF, fingerprint: FP, expectedDigest: TARGET, run });
  assert.deepEqual(Object.keys(result).sort(), ['bundleSha256', 'digest', 'fingerprint', 'nodes', 'ref']);
  assert.equal(result.bundleSha256, SHA);
  assert.equal(result.digest, TARGET);
  assert.equal(calls.filter((c) => c.command === 'kind' && c.args[0] === 'load').length, 0);
  assert.equal(runCall(calls).args[9], TARGET);
});

test('ensureAgentArtifact refuses evidence mismatch before any node access', () => {
  const { run, calls } = withEv((e) => { e.stored.pins.ai = '7.0.1'; });
  assert.throws(() => ensureAgentArtifact({ ref: REF, fingerprint: FP, expectedDigest: TARGET, run }), /fields mismatch/);
  assert.equal(calls.filter((c) => c.command === 'kind').length, 0);
});

// ---- verifyAdmittedAgentImage ----

test('verify: fresh proof returns exact {ref,fingerprint,digest,nodes} with host inspected first and last', () => {
  const { run, calls } = fake();
  const proof = verifyAdmittedAgentImage(binding(), { run });
  assert.deepEqual(proof, binding());
  assert.deepEqual(Object.keys(proof).sort(), ['digest', 'fingerprint', 'nodes', 'ref']);
  assert.equal(calls.filter((c) => c.args[0] === 'run').length, 0, 'no container');
  assert.equal(calls.filter((c) => c.command === 'kind' && c.args[0] !== 'get').length, 0, 'no import');
  assert.equal(calls.filter((c) => c.command === 'kind' && c.args[0] === 'get').length, 1, 'single inventory');
  const idx = calls.map((c) => (c.args[3]?.includes('fingerprint') ? 'label' : c.args[0] === 'image' ? 'id' : c.args[0]));
  assert.deepEqual(idx.slice(0, 2), ['label', 'id']);
  assert.deepEqual(idx.slice(-2), ['label', 'id']);
  assert.ok(!calls.some((c) => c.args[0] === 'image' && (c.args[1] === 'tag' || c.args[1] === 'save')));
});

test('verify: bad binding shape refuses before any command', () => {
  for (const bad of [
    null,
    binding({ ref: `offscreen-dev-workspace:agent-${'b'.repeat(64)}` }),
    binding({ ref: 'offscreen-dev-workspace:union-0123456789abcdef' }),
    binding({ fingerprint: 'b'.repeat(64) }),
    binding({ digest: 'sha256:bad' }),
    binding({ nodes: null }),
  ]) {
    const { run, calls } = fake();
    assert.throws(() => verifyAdmittedAgentImage(bad, { run }));
    assert.equal(calls.length, 0);
  }
});

test('verify: host label, host ID and host retarget at end refuse', () => {
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run: fake({ label: 'b'.repeat(64) }).run }), /label mismatch/);
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run: fake({ ids: [OTHER_TARGET] }).run }), /does not match host/);
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run: fake({ ids: [TARGET, OTHER_TARGET] }).run }), /does not match host/);
});

test('verify: stored equality alone is not proof - node retarget with same config refuses', () => {
  const { run } = fake({ nodes: { [CP]: TARGET, [WK]: OTHER_TARGET } });
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run }), /node mismatch node=offscreen-dev-worker/);
});

test('verify: same config ID but different target digest refuses on every node', () => {
  const { run } = fake({ nodes: { [CP]: OTHER_TARGET, [WK]: OTHER_TARGET }, configs: { [OTHER_TARGET]: CONFIG } });
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run }), /node mismatch/);
});

test('verify: binding whose own node targets differ from binding.digest refuses', () => {
  const b = binding();
  b.nodes[WK] = { targetDigest: OTHER_TARGET, manifestDigest: OTHER_TARGET, configId: CONFIG };
  const { run } = fake({ nodes: { [CP]: TARGET, [WK]: OTHER_TARGET } });
  assert.throws(() => verifyAdmittedAgentImage(b, { run }), /node mismatch/);
});

test('verify: manifest and config mismatch refuse', () => {
  const b = binding();
  b.nodes[CP] = { ...b.nodes[CP], manifestDigest: MANIFEST };
  assert.throws(() => verifyAdmittedAgentImage(b, { run: fake().run }), /node mismatch node=offscreen-dev-control-plane/);
  const c = binding();
  c.nodes[WK] = { ...c.nodes[WK], configId: hex('b') };
  assert.throws(() => verifyAdmittedAgentImage(c, { run: fake().run }), /node mismatch node=offscreen-dev-worker/);
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run: fake({ configs: { [TARGET]: hex('b') } }).run }), /node mismatch/);
});

test('verify: node absent from the actual node refuses (no import)', () => {
  const { run, calls } = fake({ nodes: { [CP]: TARGET, [WK]: null } });
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run }), /node mismatch node=offscreen-dev-worker/);
  assert.equal(calls.filter((c) => c.command === 'kind' && c.args[0] === 'load').length, 0);
});

test('verify: missing, foreign and extra stored node sets refuse', () => {
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run: fake({ inventory: [CP] }).run }), /kind node count/);
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run: fake({ inventory: [CP, 'offscreen-dev-foreign'] }).run }), /foreign kind node|missing expected/);
  const missing = binding();
  delete missing.nodes[WK];
  assert.throws(() => verifyAdmittedAgentImage(missing, { run: fake().run }), /node set mismatch/);
  const extra = binding();
  extra.nodes['offscreen-dev-extra'] = extra.nodes[CP];
  assert.throws(() => verifyAdmittedAgentImage(extra, { run: fake().run }), /node set mismatch/);
  const swapped = binding();
  swapped.nodes = { [CP]: swapped.nodes[CP], 'offscreen-dev-other': swapped.nodes[WK] };
  assert.throws(() => verifyAdmittedAgentImage(swapped, { run: fake().run }), /node set mismatch/);
});

test('verify: unreadable node listing refuses', () => {
  const base = fake();
  const run = (command, args, o) => (args[0] === 'exec' && args.at(-1) === 'ls' ? fail() : base.run(command, args, o));
  assert.throws(() => verifyAdmittedAgentImage(binding(), { run }), /node image inspect failed/);
});
