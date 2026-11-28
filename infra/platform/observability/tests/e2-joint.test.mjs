// OBS-E2-13 T01 | joined source/offline qualification (file-level part).
//
// No cluster, no network, no image pull. The pinned Prometheus image is used
// only if it is already present locally (`docker image inspect`); otherwise the
// promtool tests are reported as explicit skips "NOT RUN: pinned image absent".
// Frozen H03 overview expressions are copied programmatically from
// OVERVIEW-CONTRACT.json and are never edited here. A fixture that contradicts
// the NATIVE-INPUTS H03 predicates must fail the qualification gate;
// never change the frozen expression merely to make a test pass.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parse as parseYaml } from 'yaml';
import { deriveIncomingReservation, EXPECTED_RESERVATION } from '../e2-capacity.mjs';
import {
  loadArtifacts,
  loadObservabilityVariants,
  loadOperationalArtifactSet,
} from '../artifacts.mjs';
import {
  ARTIFACT_HISTORY_ROWS,
  E2_INTERMEDIATE_ROWS,
} from '../artifact-history.mjs';
import {
  classifyOperationalInventory,
  observeOperationalObservability,
} from '../readiness.mjs';

// Same process-lifetime source-tree lock as the sibling suites (render.test.mjs
// rewrites checked-in values files while it runs).
function acquireSourceTreeLock() {
  const dir = join(tmpdir(), 'offscreen-obs-artifact-tests.lock');
  const pidFile = join(dir, 'pid');
  for (;;) {
    try {
      mkdirSync(dir);
      writeFileSync(pidFile, String(process.pid));
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      try {
        process.kill(Number(readFileSync(pidFile, 'utf8')), 0);
      } catch (probe) {
        if (probe?.code === 'ESRCH')
          rmSync(dir, { recursive: true, force: true });
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
}
acquireSourceTreeLock();

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const repo = join(root, '..', '..', '..');
const work = mkdtempSync(join(tmpdir(), 'e2-joint-'));
test.after(() => rmSync(work, { recursive: true, force: true }));
const clone = (v) => JSON.parse(JSON.stringify(v));

// ------------------------------------------------------ test-only trust
function makeRoot(cn) {
  const key = join(work, `${cn}.key`);
  const crt = join(work, `${cn}.crt`);
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
      '-nodes', '-keyout', key, '-out', crt, '-subj', `/CN=${cn}`, '-days', '30',
      '-addext', 'basicConstraints=critical,CA:TRUE'],
    { stdio: 'ignore' },
  );
  const x = new X509Certificate(readFileSync(crt));
  const lines = x.raw.toString('base64').match(/.{1,64}/g);
  return {
    caSha256: createHash('sha256').update(x.raw).digest('hex'),
    caPem: `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`,
  };
}
const BODY = {
  schema: 1,
  contextName: 'kind-offscreen-dev',
  kubeSystemUid: 'kube-system-uid',
  baselineUid: 'baseline-uid',
  nodes: ['offscreen-dev-control-plane', 'offscreen-dev-worker'].map(
    (name, i) => ({
      name,
      nodeUid: `node-uid-${i}`,
      dockerId: String(i + 1).repeat(64),
      ...makeRoot(name),
    }),
  ),
};
const BINDING = {
  ...BODY,
  bindingSha256: createHash('sha256').update(JSON.stringify(BODY)).digest('hex'),
};

// ------------------------------------------------------------- renders
const DEV_E2 = loadArtifacts('dev', { variant: 'dev-e2', kubeletTrust: BINDING });
const DEV_BASE = loadArtifacts('dev', { variant: 'dev-e1-base' });
const DEV_DEVELOPER = loadArtifacts('dev', { variant: 'dev-e1-developer' });
const RELEASE = loadArtifacts('release', { variant: 'release-e1' });
const promConfigMap = (bundle) =>
  bundle.documents.find(
    (d) => d.kind === 'ConfigMap' && d.metadata.name === 'obs-prometheus',
  );

// ------------------------------------------------------- pinned image gate
const PINNED =
  'quay.io/prometheus/prometheus@sha256:9332054523223e2ddc18d8101799d54a4a8d823b030c53216f063a6c117773cd';
const lockText = readFileSync(join(root, 'locks/images.tsv'), 'utf8');
const lockLine = lockText.split('\n').find((l) => l.startsWith('prometheus\t'));
const imagePresent =
  spawnSync('docker', ['image', 'inspect', PINNED, '--format', '{{.Id}}'], {
    encoding: 'utf8',
  }).status === 0;
const SKIP = 'NOT RUN: pinned image absent';
const gated = (name, fn) =>
  test(name, imagePresent ? {} : { skip: SKIP }, fn);

// Deliver only generated public fixture files through Docker stdin. The daemon
// need not share the WSL filesystem. The image root is read-only; bounded
// tmpfs mounts contain the fixture files, made read-only before promtool starts.
// The shell is a fixed bootstrap, not generated from fixture content.
const PROMTOOL_STARTED = 'OFFSCREEN_PROMTOOL_EXEC';
const STAGE_SCRIPT = `set -eu
config="$1"; ca="$2"; token="$3"; shift 3
tar -xf - -C /work
if [ "$config" = 1 ]; then
  cp /work/* /etc/config/
  chmod 0444 /etc/config/*
fi
if [ -n "$ca" ]; then
  cp "/work/$ca" /etc/offscreen/kubelet-trust/ca.pem
  chmod 0444 /etc/offscreen/kubelet-trust/ca.pem
fi
if [ -n "$token" ]; then
  cp "/work/$token" /var/run/secrets/kubernetes.io/serviceaccount/token
  chmod 0444 /var/run/secrets/kubernetes.io/serviceaccount/token
fi
chmod 0444 /work/*
printf '%s\\n' OFFSCREEN_PROMTOOL_EXEC
exec /bin/promtool "$@"`;

function promtool(args, mounts, dir) {
  const files = readdirSync(dir).sort();
  assert.ok(files.length > 0, 'fixture archive must not be empty');
  for (const file of files) assert.match(file, /^[A-Za-z0-9_.-]+$/);
  const archive = spawnSync('tar', ['-C', dir, '-cf', '-', '--', ...files], {
    timeout: 15000, maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(archive.status, 0, archive.error?.message ?? archive.stderr?.toString());
  let config = '0';
  let ca = '';
  let token = '';
  const tmpfs = (path, size) => ['--tmpfs', `${path}:rw,nosuid,nodev,noexec,size=${size},mode=1777`];
  const extra = [];
  for (const [src, dst] of mounts) {
    if (dst === '/etc/config') {
      assert.equal(src, dir);
      assert.equal(config, '0', 'duplicate config mount');
      config = '1';
      extra.push(...tmpfs(dst, '64m'));
    } else {
      assert.equal(dirname(src), dir);
      const name = basename(src);
      assert.ok(files.includes(name));
      if (dst === '/etc/offscreen/kubelet-trust/ca.pem') {
        assert.equal(ca, '', 'duplicate CA fixture');
        ca = name;
      } else if (dst === '/var/run/secrets/kubernetes.io/serviceaccount/token') {
        assert.equal(token, '', 'duplicate token fixture');
        token = name;
      } else assert.fail(`unexpected fixture destination: ${dst}`);
      extra.push(...tmpfs(dirname(dst), '1m'));
    }
  }
  const argv = [
    'run', '--rm', '-i', '--pull=never', '--network', 'none', '--read-only',
    '--tmpfs', '/tmp:rw,size=256m', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    ...tmpfs('/work', '64m'), ...extra,
    '--workdir', '/work', '--entrypoint', '/bin/sh', PINNED,
    '-c', STAGE_SCRIPT, 'offscreen-fixture', config, ca, token, ...args,
  ];
  const r = spawnSync('docker', argv, {
    input: archive.stdout, encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024,
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? '\n' + r.error.message : ''}`;
  assert.ok(!r.error && r.stdout?.split('\n').includes(PROMTOOL_STARTED),
    `promtool fixture transport failed (exit=${r.status}): ${out}`);
  return { status: r.status, out, argv };
}

test('pinned Prometheus image equals the lock', () => {
  assert.ok(lockLine, 'prometheus lock row');
  assert.equal(lockLine.split('\t')[1], PINNED);
});

// ------------------------------------------------- A1 promtool check config
/**
 * Full validation: every file the config references (ca_file,
 * credentials_file, rule_files) is staged read-only at its exact path, with
 * the real rendered ConfigMap data for rule files, the real public test CA for
 * ca_file, and a placeholder token. No --syntax-only anywhere.
 */
function checkRenderedConfig(bundle, label) {
  const cm = promConfigMap(bundle);
  const dir = mkdtempSync(join(work, `cfg-${label}-`));
  // The pinned chart mounts the server ConfigMap at /etc/config. Materialize
  // its exact data rather than inventing an empty rule file when one is missing.
  for (const [key, value] of Object.entries(cm.data)) {
    assert.match(key, /^[A-Za-z0-9_.-]+$/);
    assert.ok(key !== '.' && key !== '..');
    assert.equal(typeof value, 'string');
    writeFileSync(join(dir, key), value);
  }
  const cfg = parseYaml(cm.data['prometheus.yml']);
  const mounts = [[dir, '/etc/config']];
  for (const rf of cfg.rule_files ?? []) {
    assert.ok(rf.startsWith('/etc/config/'), `unexpected rule path: ${rf}`);
    assert.ok(Object.hasOwn(cm.data, rf.slice('/etc/config/'.length)), `missing rendered rule file: ${rf}`);
  }
  const seen = new Set();
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (['ca_file', 'credentials_file', 'cert_file', 'key_file'].includes(k) && typeof v === 'string') {
        if (seen.has(v)) continue;
        seen.add(v);
        let content;
        if (k === 'ca_file' && v === '/etc/offscreen/kubelet-trust/ca.pem') {
          const trust = bundle.documents.find((d) => d.kind === 'ConfigMap' && d.metadata.name === 'obs-kubelet-trust');
          content = trust?.data?.['ca.pem'];
          assert.ok(typeof content === 'string' && content.includes('BEGIN CERTIFICATE'), 'missing exact rendered CA');
        } else if (k === 'credentials_file' && v === '/var/run/secrets/kubernetes.io/serviceaccount/token') {
          content = 'offline-fixture-not-a-secret\n';
        } else {
          assert.fail(`unexpected referenced file ${k}: ${v}`);
        }
        const f = join(dir, `fixture-${mounts.length}`);
        writeFileSync(f, content);
        mounts.push([f, v]);
      } else walk(v);
    }
  };
  walk(cfg);
  return { ...promtool(['check', 'config', '/etc/config/prometheus.yml'], mounts, dir), mounts };
}

const CHECK_RESULTS = {};
for (const [label, bundle] of [
  ['dev-e2', DEV_E2],
  ['dev-e1-developer', DEV_DEVELOPER],
  ['release-e1', RELEASE],
]) {
  gated(
    `promtool check config (FULL validation, referenced files staged at exact paths) passes for rendered ${label}`,
    () => {
      const r = checkRenderedConfig(bundle, label);
      CHECK_RESULTS[label] = r;
      console.log(`# promtool check config ${label} exit=${r.status}\n# ${r.out.trim().replace(/\n/g, '\n# ')}`);
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /SUCCESS/);
    },
  );
}
gated('promtool check config: dev-e2 server config differs from release only where selected, release unchanged exit status', () => {
  assert.equal(CHECK_RESULTS['release-e1']?.status, 0);
  assert.equal(CHECK_RESULTS['dev-e2']?.status, CHECK_RESULTS['release-e1']?.status);
});
gated('promtool check config rejects a corrupted E2 config (negative control)', () => {
  const cm = clone(promConfigMap(DEV_E2));
  cm.data['prometheus.yml'] += '\nrule_files_typo_key: [\n';
  const dir = mkdtempSync(join(work, 'cfg-neg-'));
  writeFileSync(join(dir, 'prometheus.yml'), cm.data['prometheus.yml']);
  const r = promtool(['check', 'config', '--syntax-only', '/work/prometheus.yml'], [], dir);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /yaml|unmarshal|pars(?:e|ing)/i, 'expect a configuration parse error');
});

// ------------------------------------------------------ A2 H03 fixtures
const CONTRACT = JSON.parse(
  readFileSync(
    join(repo, 'work/changes/open/observability-infrastructure-visibility/OVERVIEW-CONTRACT.json'),
    'utf8',
  ),
);
const recName = (c) => `h03:row:${c.replace(/-/g, '_')}`; // '-' is illegal in metric names
const ROW = Object.fromEntries(CONTRACT.rows.map((r) => [r.component, r]));
const T_END = 1200; // eval time (s); samples every 15s
const CUR = (v) => `${v}x80`; // 0..1200s: current
const STALE = (v) => `${v}x72`; // ends 1080s: 120s old at eval (> 90s window, < 5m lookback)
const INC = () => '1+1x80'; // increasing counter

const lab = (o) =>
  `{${Object.entries(o).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(',')}}`;
const S = (metric, labels, age = 'cur', v = 1) => ({
  series: `${metric}${lab(labels)}`,
  values: age === 'stale' ? STALE(v) : age === 'inc' ? INC() : CUR(v),
});
const KSM = { job: 'kube-state-metrics', instance: 'ksm:8080' };
const SELF = { job: 'kube-state-metrics-self', instance: 'ksm:8081' };

/** KSM + self targets and per-resource list/watch counters. */
function ksmBase({
  resources,
  ksm = 'up', // up | down | stale | absent
  self = 'up',
  list = 'ok', // ok | absent | error-inc | stale
  watch = 'ok',
} = {}) {
  const out = [];
  const tgt = (labels, st) => {
    if (st === 'absent') return;
    out.push(S('up', labels, st === 'stale' ? 'stale' : 'cur', st === 'down' ? 0 : 1));
  };
  tgt(KSM, ksm);
  tgt(SELF, self);
  for (const resource of resources) {
    for (const [fam, mode] of [['kube_state_metrics_list_total', list], ['kube_state_metrics_watch_total', watch]]) {
      if (mode === 'absent') continue;
      const l = { ...SELF, resource, result: 'success' };
      out.push(S(fam, l, mode === 'stale' ? 'stale' : 'cur', 5));
      out.push(S(fam, { ...SELF, resource, result: 'error' }, mode === 'error-inc' ? 'inc' : 'cur', 0));
    }
  }
  return out;
}

const STATUS = (inventory, readiness, scrape_state, freshness) => ({
  inventory, readiness, scrape_state, freshness,
});
const TARGET = {
  up: ['Current expected targets up', 'Current expected groups'],
  down: ['Current target down', 'Current expected groups'],
  missing: ['Missing, stale or incomplete targets', 'Missing, stale or incomplete'],
};

// --- One Docker execution per component batch. Recording evaluation at 20m
// avoids evaluating the large frozen expressions at every 15s input sample.
// No automatic per-fixture reruns: a failed batch fails once with diagnostics.
const rowMetadata = (r) => ({
  component: r.component,
  observable_identity: [r.namespace, r.identityKind, r.identities.join(', ')].filter(Boolean).join(' / '),
  expected_scrape: r.expectedScrape,
  coverage: r.coverage,
  limitation: r.limitation,
});
function runBatchOnce(components, groups) {
  const dir = mkdtempSync(join(work, 'rules-'));
  const rules = { groups: [{ name: 'h03', rules: components.map((c) => ({ record: recName(c), expr: ROW[c].target.expr })) }] };
  writeFileSync(join(dir, 'rules.yml'), JSON.stringify(rules));
  const tests = groups.map((g) => ({
    name: g.name,
    interval: '15s',
    input_series: g.series,
    promql_expr_test: g.checks.flatMap((ck) => {
      const sel = recName(ck.component);
      const meta = rowMetadata(ROW[ck.component]);
      const at = (expr, exp_samples) => ({ expr, eval_time: `${T_END}s`, exp_samples });
      if (ck.exact) {
        // Exact unaggregated sample: all nine fields, one row, value 1.
        return [at(sel, [{ labels: sel + lab({ ...meta, ...ck.exact }), value: 1 }])];
      }
      // A forbidden state alone is vacuous if the whole row disappeared.
      // Require exactly one row, correct metadata, all status labels, value 1.
      const statusFields = ['inventory', 'readiness', 'scrape_state', 'freshness'];
      const match = Object.entries(meta).map(([k, v]) => `${k}=${JSON.stringify(v)}`).concat(statusFields.map((k) => `${k}!=""`)).join(',');
      const one = [{ labels: '{}', value: 1 }];
      return [
        at(`count(${sel})`, one),
        at(`sum(${sel})`, one),
        at(`count(${sel}{${match}})`, one),
        at(`count(${sel}${lab(ck.forbid)})`, []),
      ];
    }),
  }));
  writeFileSync(join(dir, 'test.yml'), JSON.stringify({ rule_files: ['rules.yml'], evaluation_interval: '20m', tests }));
  return promtool(['test', 'rules', '/work/test.yml'], [], dir);
}

function suite(title, components, groups) {
  gated(`promtool test rules [${title}]: ${groups.length} fixture groups`, () => {
    const r = runBatchOnce(components, groups);
    console.log(`# promtool test rules [${title}] exit=${r.status} groups=${groups.length}\n${r.out}`);
    assert.equal(r.status, 0, r.out);
  });
}

// ---------------------------------------------------- plain workload rows
const PLAIN = CONTRACT.rows.filter(
  (r) =>
    ['Deployment', 'StatefulSet'].includes(r.identityKind) &&
    r.component !== 'temporal',
);
const kindInfo = (r) =>
  r.identityKind === 'Deployment'
    ? { resource: '*v1.Deployment', spec: 'kube_deployment_spec_replicas', ready: 'kube_deployment_status_replicas_ready', label: 'deployment' }
    : { resource: '*v1.StatefulSet', spec: 'kube_statefulset_replicas', ready: 'kube_statefulset_status_replicas_ready', label: 'statefulset' };

function workloadGroups(r) {
  const k = kindInfo(r);
  const id = { namespace: r.namespace, [k.label]: r.identities[0] };
  const other = { namespace: r.namespace, [k.label]: 'unrelated-workload' };
  const job = r.jobs[0];
  const isKsm = job === 'kube-state-metrics';
  const isSelf = job === 'kube-state-metrics-self';
  const own = isKsm || isSelf;
  const tgtLabels = { job, instance: 't:1' };
  const unrelatedPod = (extra = []) => [
    S('kube_pod_owner', { ...KSM, namespace: r.namespace, pod: 'unrelated-0', uid: 'u-x', owner_kind: 'ReplicaSet', owner_name: 'unrelated', owner_is_controller: 'true' }),
    S('kube_pod_status_ready', { ...KSM, namespace: r.namespace, pod: 'unrelated-0', uid: 'u-x', condition: 'true' }),
    ...extra,
  ];
  const world = ({ ksmOpts = {}, spec = 1, ready = 1, absent = false, dupSpec = false, noReady = false, noGlobal = false, target = 'up' } = {}) => {
    const s = ksmBase({ resources: [k.resource], ...ksmOpts });
    if (!absent) {
      s.push(S(k.spec, { ...KSM, ...id }, 'cur', spec));
      if (!noReady) s.push(S(k.ready, { ...KSM, ...id }, 'cur', ready));
      if (dupSpec) s.push(S(k.spec, { ...KSM, ...id, extra: 'dup' }, 'cur', spec));
    }
    if (!noGlobal) s.push(S(k.spec, { ...KSM, ...other }, 'cur', 1), S(k.ready, { ...KSM, ...other }, 'cur', 1));
    s.push(...unrelatedPod());
    if (!own) {
      if (target === 'up' || target === 'dup') s.push(S('up', tgtLabels, 'cur', 1));
      if (target === 'dup') s.push(S('up', { job, instance: 't:2' }, 'cur', 1));
      if (target === 'down') s.push(S('up', tgtLabels, 'cur', 0));
      if (target === 'stale') s.push(S('up', tgtLabels, 'stale', 1));
    }
    return s;
  };
  const sc = (name, series, exact, forbid) => ({
    name: `${r.component} | ${name}`,
    series,
    checks: [{ component: r.component, ...(exact ? { exact } : { forbid }) }],
  });
  // Row's own scrape status derives from KSM/self target state for the two
  // inventory rows, from the fixed target otherwise.
  const scrape = (ksmOpts, target = 'up') => {
    if (isKsm) return ksmOpts?.ksm === 'down' ? TARGET.down : ['absent', 'stale'].includes(ksmOpts?.ksm) ? TARGET.missing : TARGET.up;
    if (isSelf) return ksmOpts?.self === 'down' ? TARGET.down : ['absent', 'stale'].includes(ksmOpts?.self) ? TARGET.missing : TARGET.up;
    return TARGET[target === 'up' ? 'up' : target === 'down' ? 'down' : 'missing'];
  };
  const mk = (name, w, [inv, rdy], ksmOpts, target = 'up') =>
    sc(name, world({ ...w, ksmOpts, target }), STATUS(inv, rdy, ...scrape(ksmOpts, target)));
  const present = 'Observed present';
  const groups = [
    mk('exact workload present and ready (healthy KSM, unrelated workload and Pod in namespace)', {}, [present, 'Observed replicas ready']),
    mk('exact workload absent with unrelated Pod and unrelated workload in namespace is Not observed, never present/ready', { absent: true }, ['Not observed in cache', 'No observed workload']),
    mk('all desired zero is parked, a real measured zero (spec 0, ready 0)', { spec: 0, ready: 0 }, [present, 'Desired replicas zero (parked)']),
    mk('missing Pods: desired 1, ready 0 (real measured zero) is not ready', { spec: 1, ready: 0 }, [present, 'Not all ready / mixed desired']),
    mk('mixed desired 2, ready 1 is not ready', { spec: 2, ready: 1 }, [present, 'Not all ready / mixed desired']),
    mk('missing global workload family with healthy list/watch is Unknown, not absent', { absent: true, noGlobal: true }, ['Unknown', 'Unknown']),
    mk('duplicate exact workload samples are ambiguous, never ready', { dupSpec: true }, ['Observed incomplete or ambiguous', 'Unknown']),
    mk('ready series missing while desired present is Unknown readiness (no zero fabricated)', { noReady: true }, [present, 'Unknown']),
    mk('degraded KSM: list errors increasing is Unknown', {}, ['Unknown', 'Unknown'], { list: 'error-inc' }),
    mk('degraded KSM: watch errors increasing is Unknown', {}, ['Unknown', 'Unknown'], { watch: 'error-inc' }),
    mk('absent list counters is Unknown', {}, ['Unknown', 'Unknown'], { list: 'absent' }),
    mk('absent watch counters is Unknown', {}, ['Unknown', 'Unknown'], { watch: 'absent' }),
    mk('stale list counters is Unknown', {}, ['Unknown', 'Unknown'], { list: 'stale' }),
    mk('stale KSM target (120s old) is Unknown', {}, ['Unknown', 'Unknown'], { ksm: 'stale' }),
    mk('current KSM target down is Unknown', {}, ['Unknown', 'Unknown'], { ksm: 'down' }),
    mk('absent KSM target is Unknown', {}, ['Unknown', 'Unknown'], { ksm: 'absent' }),
    mk('absent self-health target (no list/watch confidence) is Unknown', {}, ['Unknown', 'Unknown'], { self: 'absent' }),
    mk('self-health target down is Unknown', {}, ['Unknown', 'Unknown'], { self: 'down' }),
  ];
  if (!own) {
    groups.push(
      mk('current scrape target down with healthy workload: Current target down, readiness unaffected', {}, [present, 'Observed replicas ready'], undefined, 'down'),
      mk('absent scrape target with healthy workload is Missing, not up', {}, [present, 'Observed replicas ready'], undefined, 'absent'),
      mk('stale scrape target (120s) with healthy workload is Missing, not up', {}, [present, 'Observed replicas ready'], undefined, 'stale'),
      sc('duplicate scrape targets for a one-fixed-target row never read as up', world({ target: 'dup' }), null, { scrape_state: 'Current expected targets up' }),
      sc('workload absent while target is up: scrape up never implies workload present', world({ absent: true }), null, { inventory: present }),
    );
  }
  return groups;
}

for (const r of PLAIN) suite(`workload ${r.component}`, [r.component], workloadGroups(r));

// --------------------------------------------------------------- node rows
function nodeGroups(r) {
  const job = r.jobs[0];
  const N = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
  const nodeCond = (n, v = 1, extra = {}) =>
    S('kube_node_status_condition', { ...KSM, node: n, condition: 'Ready', status: 'true', ...extra }, 'cur', v);
  const tgt = (n, i = 1, v = 1, age = 'cur') =>
    S('up', { job, node: n, instance: `${n}:10250${i}`.replace('10250', '10250') }, age, v);
  const world = ({ ksmOpts = {}, conds = N.map((n) => nodeCond(n)), targets = N.map((n) => tgt(n)) } = {}) => [
    ...ksmBase({ resources: ['*v1.Node'], ...ksmOpts }), ...conds, ...targets,
  ];
  const sc = (name, series, exact, forbid) => ({
    name: `${r.component} | ${name}`, series,
    checks: [{ component: r.component, ...(exact ? { exact } : { forbid }) }],
  });
  return [
    sc('both nodes Ready and both targets up', world(), STATUS('Both nodes observed', 'Both nodes Ready', ...TARGET.up)),
    sc('worker node not Ready (measured 0)', world({ conds: [nodeCond(N[0]), nodeCond(N[1], 0)] }), STATUS('Both nodes observed', 'Not both nodes Ready', ...TARGET.up)),
    sc('only one node observed is incomplete', world({ conds: [nodeCond(N[0])] }), null, { inventory: 'Both nodes observed' }),
    sc('neither node observed (global family from another node name)', world({ conds: [nodeCond('some-other-node')] }), STATUS('Neither node observed', 'No observed nodes', ...TARGET.up)),
    sc('duplicate sample for one node identity is ambiguous, never Both nodes observed', world({ conds: [nodeCond(N[0]), nodeCond(N[0], 1, { extra: 'dup' }), nodeCond(N[1])] }), null, { inventory: 'Both nodes observed' }),
    sc('two distinct node identities required: both targets claiming the same node is not up', world({ targets: [tgt(N[0], 1), tgt(N[0], 2)] }), null, { scrape_state: 'Current expected targets up' }),
    sc('a third node identity replacing the worker target is not up', world({ targets: [tgt(N[0]), tgt('rogue-node')] }), null, { scrape_state: 'Current expected targets up' }),
    sc('one node target missing is Missing', world({ targets: [tgt(N[0])] }), STATUS('Both nodes observed', 'Both nodes Ready', ...TARGET.missing)),
    sc('one node target down: Current target down wins over the other being up', world({ targets: [tgt(N[0]), tgt(N[1], 1, 0)] }), STATUS('Both nodes observed', 'Both nodes Ready', ...TARGET.down)),
    sc('one node target stale (120s) is Missing', world({ targets: [tgt(N[0]), tgt(N[1], 1, 1, 'stale')] }), STATUS('Both nodes observed', 'Both nodes Ready', ...TARGET.missing)),
    sc('degraded KSM node list errors: inventory Unknown', world({ ksmOpts: { list: 'error-inc' } }), STATUS('Unknown', 'Unknown', ...TARGET.up)),
    sc('absent node watch counters: inventory Unknown', world({ ksmOpts: { watch: 'absent' } }), STATUS('Unknown', 'Unknown', ...TARGET.up)),
    sc('stale KSM target: Unknown', world({ ksmOpts: { ksm: 'stale' } }), STATUS('Unknown', 'Unknown', ...TARGET.up)),
  ];
}
for (const c of ['kubelet-resource', 'kubelet-cadvisor-network'])
  suite(`node ${c}`, [c], nodeGroups(ROW[c]));

// ---------------------------------------------------------- namespace rows
const NS_ROWS = CONTRACT.rows.filter((r) => r.identityKind === 'Namespace');
function nsGroups(r) {
  const ph = (ns, v = 1) => S('kube_namespace_status_phase', { ...KSM, namespace: ns, phase: 'Active' }, 'cur', v);
  const NE = ['Not enrolled', 'Not applicable'];
  const sc = (name, series, exact, forbid) => ({
    name: `${r.component} | ${name}`, series,
    checks: [{ component: r.component, ...(exact ? { exact } : { forbid }) }],
  });
  const world = (extra = [], ksmOpts = {}) => [...ksmBase({ resources: ['*v1.Namespace'], ...ksmOpts }), ...extra];
  const wl = [
    S('kube_deployment_spec_replicas', { ...KSM, namespace: r.namespace, deployment: 'x' }, 'cur', 1),
    S('kube_deployment_status_replicas_ready', { ...KSM, namespace: r.namespace, deployment: 'x' }, 'cur', 0),
  ];
  return [
    sc('Namespace Active', world([ph(r.namespace)]), STATUS('Namespace observed', 'Namespace Active; workloads not assessed', ...NE)),
    sc('Namespace-only row is not controller-ready even with a not-ready workload present', world([ph(r.namespace), ...wl]), STATUS('Namespace observed', 'Namespace Active; workloads not assessed', ...NE)),
    sc('Namespace phase Active measured 0', world([ph(r.namespace, 0)]), STATUS('Namespace observed', 'Namespace not Active; workloads not assessed', ...NE)),
    sc('Namespace absent while others observed is Not observed', world([ph('some-other-ns')]), null, { inventory: 'Namespace observed' }),
    sc('degraded KSM (namespace list errors) is Unknown', world([ph(r.namespace)], { list: 'error-inc' }), STATUS('Unknown', 'Unknown', ...NE)),
    sc('stale KSM is Unknown', world([ph(r.namespace)], { ksm: 'stale' }), STATUS('Unknown', 'Unknown', ...NE)),
    sc('absent watch is Unknown', world([ph(r.namespace)], { watch: 'absent' }), STATUS('Unknown', 'Unknown', ...NE)),
  ];
}
suite('namespace rows', NS_ROWS.map((r) => r.component), NS_ROWS.flatMap(nsGroups));

test('traefik row is static Not applicable / Not enrolled and needs no series', () => {
  const e = ROW.traefik.target.expr;
  for (const s of ['Not applicable to dev', 'Not applicable', 'Not enrolled']) assert.ok(e.includes(`"${s}"`));
  assert.ok(!/\bup\{|kube_/.test(e));
});

// --------------------------------------------------------------- PostgreSQL
const PGNS = 'offscreen-dev-postgres';
function pgGroups() {
  const pods = ['dev-pg-1', 'dev-pg-2'];
  const own = (p, age = 'cur', extra = {}) =>
    S('kube_pod_owner', { ...KSM, namespace: PGNS, pod: p, uid: `uid-${p}`, owner_kind: 'Cluster', owner_name: 'dev-pg', owner_is_controller: 'true', ...extra }, age);
  const rdy = (p, v = 1, uid = `uid-${p}`) =>
    S('kube_pod_status_ready', { ...KSM, namespace: PGNS, pod: p, uid, condition: 'true' }, 'cur', v);
  const tgt = (p, v = 1, age = 'cur', i = 1) =>
    S('up', { job: 'postgres-cnpg', namespace: PGNS, pod: p, instance: `10.0.0.${i}:9187` }, age, v);
  const unrelated = [
    S('kube_pod_owner', { ...KSM, namespace: 'offscreen-dev-redis', pod: 'redis-0', uid: 'uid-r', owner_kind: 'ReplicaSet', owner_name: 'redis-x', owner_is_controller: 'true' }),
  ];
  const world = ({ owners = pods.map((p) => own(p)), ready = pods.map((p) => rdy(p)), targets = pods.map((p, i) => tgt(p, 1, 'cur', i + 1)), ksmOpts = {}, noFamily = false } = {}) => [
    ...ksmBase({ resources: ['*v1.Pod'], ...ksmOpts }),
    ...owners, ...ready, ...targets, ...(noFamily ? [] : unrelated),
  ];
  const sc = (name, series, exact, forbid) => ({
    name: `postgres | ${name}`, series, checks: [{ component: 'postgres', ...(exact ? { exact } : { forbid }) }],
  });
  const OK_INV = ['Owned Pods observed', 'All observed owned Pods Ready'];
  const MATCH = 'Current up; observed Pod set matches';
  const MISMATCH = 'Observed up; Pod coverage mismatch';
  const UNKNOWN = 'Observed up; Pod coverage unknown';
  const f = 'Current expected groups';
  return [
    sc('confident complete sets match (2 owned Pods, 2 current targets)', world(), STATUS(...OK_INV, MATCH, f)),
    sc('confident unequal sets mismatch: owned Pod without a target', world({ targets: [tgt(pods[0])] }), STATUS(...OK_INV, MISMATCH, f)),
    sc('confident unequal sets mismatch: target for a Pod with no owner sample', world({ owners: [own(pods[0])], ready: [rdy(pods[0])] }), STATUS('Owned Pods observed', 'All observed owned Pods Ready', MISMATCH, f)),
    sc('residual E: current up for one owned Pod, second matching owner sample 120s old and its target missing => coverage unknown', world({ owners: [own(pods[0]), own(pods[1], 'stale')], targets: [tgt(pods[0])] }), null, { scrape_state: MATCH }),
    sc('residual E (exact): stale matching owner suppresses inventory/readiness and coverage confidence', world({ owners: [own(pods[0]), own(pods[1], 'stale')], targets: [tgt(pods[0])] }), STATUS('Unknown', 'Unknown', UNKNOWN, f)),
    sc('stale matching owner sample with all targets present is not a confident match', world({ owners: [own(pods[0]), own(pods[1], 'stale')] }), null, { scrape_state: MATCH }),
    sc('missing global Pod-owner family (positive Pod list/watch) => coverage unknown, never match/mismatch', world({ owners: [], ready: [], noFamily: true }), STATUS('Unknown', 'Unknown', UNKNOWN, f)),
    sc('stale-only global Pod-owner family is not a confident mismatch', world({ owners: [], ready: [], targets: [tgt(pods[0])], noFamily: true }), null, { scrape_state: MISMATCH }),
    sc('CNPG with no owned Pods is not CR absence: Pod family present, no dev-pg owner => No owned Pods observed', world({ owners: [], ready: [], targets: [] }), STATUS('No owned Pods observed', 'No owned Pods observed', 'Missing, stale or incomplete targets', 'Missing, stale or incomplete')),
    sc('current down wins even when owner family is absent', world({ owners: [], ready: [], targets: [tgt(pods[0], 0)], noFamily: true }), null, { scrape_state: UNKNOWN }),
    sc('current down wins (exact) with owner family absent', world({ owners: [], ready: [], targets: [tgt(pods[0], 0)], noFamily: true }), STATUS('Unknown', 'Unknown', 'Current target down', f)),
    sc('current down wins when the owner sample is stale', world({ owners: [own(pods[0], 'stale')], ready: [rdy(pods[0])], targets: [tgt(pods[0], 0)] }), null, { scrape_state: UNKNOWN }),
    sc('current target down with a healthy Cluster (readiness independent)', world({ targets: [tgt(pods[0], 0), tgt(pods[1])] }), STATUS(...OK_INV, 'Current target down', f)),
    sc('same-named Pod with a wrong owner kind is not owned (target without owner => mismatch, not match)', world({ owners: [own(pods[0]), own(pods[1], 'cur', { owner_kind: 'StatefulSet' })] }), null, { scrape_state: MATCH }),
    sc('same-named Pod with a wrong owner name is not owned', world({ owners: [own(pods[0]), own(pods[1], 'cur', { owner_name: 'other-pg' })] }), null, { scrape_state: MATCH }),
    sc('ready sample with a different UID does not make the owned Pod Ready', world({ ready: [rdy(pods[0]), rdy(pods[1], 1, 'uid-WRONG')] }), null, { readiness: 'All observed owned Pods Ready' }),
    sc('owned Pod with ready measured 0 is not All Ready', world({ ready: [rdy(pods[0]), rdy(pods[1], 0)] }), STATUS('Owned Pods observed', 'Owned Pods not all Ready', MATCH, f)),
    sc('duplicate target for one Pod never reads as match', world({ targets: [tgt(pods[0], 1, 'cur', 1), tgt(pods[0], 1, 'cur', 9), tgt(pods[1], 1, 'cur', 2)] }), null, { scrape_state: MATCH }),
    sc('duplicate owner sample for one Pod is not a confident owned inventory', world({ owners: [own(pods[0]), own(pods[0], 'cur', { owner_name: 'dev-pg', extra: 'dup' }), own(pods[1])] }), null, { inventory: 'Owned Pods observed' }),
    sc('absent Pod list counters => coverage unknown', world({ ksmOpts: { list: 'absent' } }), STATUS('Unknown', 'Unknown', UNKNOWN, f)),
    sc('absent Pod watch counters => coverage unknown', world({ ksmOpts: { watch: 'absent' } }), STATUS('Unknown', 'Unknown', UNKNOWN, f)),
    sc('KSM list errors increasing => coverage unknown', world({ ksmOpts: { list: 'error-inc' } }), STATUS('Unknown', 'Unknown', UNKNOWN, f)),
    sc('stale KSM target => coverage unknown', world({ ksmOpts: { ksm: 'stale' } }), STATUS('Unknown', 'Unknown', UNKNOWN, f)),
    sc('absent scrape targets with owned Pods present is Missing (no up never implied)', world({ targets: [] }), STATUS(...OK_INV, 'Missing, stale or incomplete targets', 'Missing, stale or incomplete')),
  ];
}
suite('postgres', ['postgres'], pgGroups());

// ----------------------------------------------------------------- Temporal
const TNS = 'offscreen-dev-temporal';
const ROLES = ['frontend', 'history', 'matching', 'worker'];
function temporalGroups() {
  const dep = (role) => ({ ...KSM, namespace: TNS, deployment: `temporal-${role}` });
  const rs = (role) => `temporal-${role}-abc`;
  const pod = (role) => `${rs(role)}-p1`;
  const rsOwner = (role, age = 'cur', extra = {}) =>
    S('kube_replicaset_owner', { ...KSM, namespace: TNS, replicaset: rs(role), owner_kind: 'Deployment', owner_name: `temporal-${role}`, owner_is_controller: 'true', ...extra }, age);
  const podOwner = (role, age = 'cur', extra = {}) =>
    S('kube_pod_owner', { ...KSM, namespace: TNS, pod: pod(role), uid: `uid-${role}`, owner_kind: 'ReplicaSet', owner_name: rs(role), owner_is_controller: 'true', ...extra }, age);
  const tgt = (role, { v = 1, age = 'cur', pod: p = pod(role), i = 1 } = {}) =>
    S('up', { job: 'temporal-server', role, namespace: TNS, pod: p, instance: `10.1.0.${i}:9090` }, age, v);
  const world = ({ roles = ROLES, spec = 1, ready = 1, podOwners, rsOwners, targets, ksmOpts = {}, noPodFamily = false, noRsFamily = false, extra = [] } = {}) => {
    const s = ksmBase({ resources: ['*v1.Deployment', '*v1.Pod', '*v1.ReplicaSet'], ...ksmOpts });
    for (const r of roles) s.push(S('kube_deployment_spec_replicas', dep(r), 'cur', spec), S('kube_deployment_status_replicas_ready', dep(r), 'cur', ready));
    if (!noPodFamily) s.push(...(podOwners ?? roles.map((r) => podOwner(r))));
    if (!noRsFamily) s.push(...(rsOwners ?? roles.map((r) => rsOwner(r))));
    s.push(...(targets ?? roles.map((r, i) => tgt(r, { i: i + 1 }))));
    s.push(...extra);
    return s;
  };
  const sc = (name, series, exact, forbid) => ({
    name: `temporal | ${name}`, series, checks: [{ component: 'temporal', ...(exact ? { exact } : { forbid }) }],
  });
  const MATCH = 'Current up; observed Pod set matches';
  const MISMATCH = 'Observed up; Pod coverage mismatch';
  const UNKNOWN = 'Observed up; Pod coverage unknown';
  const f = 'Current expected groups';
  const OK = ['Observed present', 'Observed replicas ready'];
  const noMatch = { scrape_state: MATCH };
  return [
    sc('complete four-role set matches', world(), STATUS(...OK, MATCH, f)),
    sc('partial Temporal roles (only 3 Deployments observed) is not complete inventory', world({ roles: ROLES.slice(0, 3), targets: ROLES.slice(0, 3).map((r, i) => tgt(r, { i: i + 1 })) }), null, { inventory: 'Observed present' }),
    sc('partial roles never read as ready', world({ roles: ROLES.slice(0, 3) }), null, { readiness: 'Observed replicas ready' }),
    sc('all desired zero (parked), no Pods/targets', world({ spec: 0, ready: 0, podOwners: [], rsOwners: [], targets: [], noPodFamily: true, noRsFamily: true }), null, { readiness: 'Observed replicas ready' }),
    sc('missing Pods: desired 1 ready 0 is not ready', world({ ready: 0 }), STATUS('Observed present', 'Not all ready / mixed desired', MATCH, f)),
    // A missing entire role fails the four-current-role gate before Pod-set comparison.
    sc('absent entire role target group => missing or incomplete targets', world({ targets: ROLES.slice(0, 3).map((r, i) => tgt(r, { i: i + 1 })) }), STATUS(...OK, ...TARGET.missing)),
    // Preserve the discriminating positive mismatch test: all four role groups
    // remain current, but an additional owned worker Pod has no scrape target.
    sc('confident unequal sets mismatch: extra owned worker Pod without a target', world({ extra: [podOwner('worker', 'cur', { pod: `${rs('worker')}-p2`, uid: 'uid-worker-p2' })] }), STATUS(...OK, MISMATCH, f)),
    sc('confident unequal sets mismatch: extra worker target without an owner', world({ targets: [...ROLES.map((r, i) => tgt(r, { i: i + 1 })), tgt('worker', { i: 9, pod: `${rs('worker')}-p2` })] }), STATUS(...OK, MISMATCH, f)),
    sc('duplicate role target is never a match', world({ targets: [...ROLES.map((r, i) => tgt(r, { i: i + 1 })), tgt('worker', { i: 9, pod: 'temporal-worker-abc-p2' })] }), null, noMatch),
    sc('wrong-role target (history pod advertised as role=worker, worker pod missing) is not a match', world({ targets: [tgt('frontend'), tgt('history', { i: 2 }), tgt('matching', { i: 3 }), S('up', { job: 'temporal-server', role: 'worker', namespace: TNS, pod: pod('history'), instance: '10.1.0.8:9090' })] }), null, noMatch),
    sc('residual F: stale Pod-owner side alone => coverage unknown', world({ podOwners: [podOwner('frontend'), podOwner('history', 'stale'), podOwner('matching'), podOwner('worker')] }), STATUS(...OK, UNKNOWN, f)),
    sc('residual F: stale selected ReplicaSet-owner side alone => coverage unknown', world({ rsOwners: [rsOwner('frontend'), rsOwner('history'), rsOwner('matching', 'stale'), rsOwner('worker')] }), STATUS(...OK, UNKNOWN, f)),
    sc('stale ReplicaSet-controller Pod owner unrelated to Temporal in the namespace conservatively refuses confidence', world({ extra: [S('kube_pod_owner', { ...KSM, namespace: TNS, pod: 'other-x-p', uid: 'uid-o', owner_kind: 'ReplicaSet', owner_name: 'other-x', owner_is_controller: 'true' }, 'stale')] }), STATUS(...OK, UNKNOWN, f)),
    sc('stale owner and absent entire role group => missing or incomplete targets', world({ podOwners: [podOwner('frontend'), podOwner('history'), podOwner('matching'), podOwner('worker', 'stale')], targets: ROLES.slice(0, 3).map((r, i) => tgt(r, { i: i + 1 })) }), STATUS(...OK, ...TARGET.missing)),
    // Same topology as the confident unequal-set fixture, except for stale
    // ownership. All four role groups remain current; neither match nor
    // mismatch is justified by the incomplete owner evidence.
    sc('residual F: stale extra worker Pod-owner and missing target => coverage unknown', world({ extra: [podOwner('worker', 'stale', { pod: `${rs('worker')}-p2`, uid: 'uid-worker-p2' })] }), STATUS(...OK, UNKNOWN, f)),
    sc('missing global Pod-owner family despite positive Pod list/watch => coverage unknown', world({ noPodFamily: true }), null, { scrape_state: MATCH }),
    sc('missing global Pod-owner family (exact) => Observed up; Pod coverage unknown', world({ noPodFamily: true }), STATUS(...OK, UNKNOWN, f)),
    sc('missing global ReplicaSet-owner family despite positive ReplicaSet list/watch => coverage unknown', world({ noRsFamily: true }), STATUS(...OK, UNKNOWN, f)),
    sc('current down wins over a missing Pod-owner family', world({ noPodFamily: true, targets: [tgt('frontend', { v: 0 }), ...ROLES.slice(1).map((r, i) => tgt(r, { i: i + 2 }))] }), STATUS(...OK, 'Current target down', f)),
    sc('current down wins over a stale ReplicaSet-owner family', world({ rsOwners: ROLES.map((r) => rsOwner(r, 'stale')), targets: [tgt('frontend', { v: 0 }), ...ROLES.slice(1).map((r, i) => tgt(r, { i: i + 2 }))] }), STATUS(...OK, 'Current target down', f)),
    sc('current target down with healthy workload (readiness unaffected)', world({ targets: [tgt('worker', { v: 0, i: 4 }), ...ROLES.slice(0, 3).map((r, i) => tgt(r, { i: i + 1 }))] }), STATUS(...OK, 'Current target down', f)),
    sc('same-named Pod owned by a different ReplicaSet (wrong owner) is not matched to the role', world({ podOwners: [podOwner('frontend'), podOwner('history', 'cur', { owner_name: 'temporal-history-zzz' }), podOwner('matching'), podOwner('worker')] }), null, noMatch),
    sc('ReplicaSet owned by a non-Deployment owner kind is not a role member', world({ rsOwners: [rsOwner('frontend'), rsOwner('history', 'cur', { owner_kind: 'Other' }), rsOwner('matching'), rsOwner('worker')] }), null, noMatch),
    sc('absent Pod list counters => coverage unknown', world({ ksmOpts: { list: 'absent' } }), null, noMatch),
    sc('absent Pod/ReplicaSet watch counters => coverage unknown', world({ ksmOpts: { watch: 'absent' } }), null, noMatch),
    sc('KSM stale => Unknown inventory/readiness', world({ ksmOpts: { ksm: 'stale' } }), null, { readiness: 'Observed replicas ready' }),
    sc('absent scrape targets is Missing', world({ targets: [] }), STATUS(...OK, 'Missing, stale or incomplete targets', 'Missing, stale or incomplete')),
  ];
}
suite('temporal', ['temporal'], temporalGroups());

// ----------------------------- exact 20-row output with no telemetry
suite('all 20 rows, empty world', CONTRACT.rows.map((r) => r.component), [{
  name: 'empty telemetry still yields exactly one honest row for every component',
  series: [],
  checks: CONTRACT.rows.map((r) => ({
    component: r.component,
    exact: r.component === 'traefik'
      ? STATUS('Not applicable to dev', 'Not applicable', 'Not enrolled', 'Not applicable')
      : STATUS('Unknown', 'Unknown', ...(r.identityKind === 'Namespace' ? ['Not enrolled', 'Not applicable'] : TARGET.missing)),
  })),
}]);


gated('negative control: promtool test rules detects a wrong expectation on the real redis expression', () => {
  const g = workloadGroups(ROW.redis)[0];
  const bad = { ...g, checks: [{ component: 'redis', exact: STATUS('Unknown', 'Unknown', ...TARGET.up) }] };
  const r = runBatchOnce(['redis'], [bad]);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /FAILED/);
});

test('contract has 20 rows and every row has a unique legal recording name', () => {
  assert.equal(CONTRACT.rows.length, 20);
  const names = CONTRACT.rows.map((r) => recName(r.component));
  assert.equal(new Set(names).size, 20);
  for (const n of names) assert.match(n, /^[a-zA-Z_:][a-zA-Z0-9_:]*$/);
  for (const r of CONTRACT.rows) assert.equal(r.target.refId, String.fromCharCode(65 + CONTRACT.rows.indexOf(r)) );
});

// ================================================== B joined offline invariants
test('exact four render artifact ids load', () => {
  assert.deepEqual(
    [DEV_BASE, DEV_DEVELOPER, DEV_E2, RELEASE].map((b) => b.artifactId),
    ['dev-e1-base', 'dev-e1-developer', 'dev-e2', 'release-e1'],
  );
});

test('actual rendered E2 reservation matches the owner-selected capacity budget', () => {
  const { cpuMilli, memoryBytes, pods, rows } = deriveIncomingReservation(DEV_E2);
  assert.deepEqual({ cpuMilli, memoryBytes, pods }, EXPECTED_RESERVATION);
  assert.equal(rows.length, 4);
});

test('history table has exactly the seven final rows and both intermediate rows', () => {
  assert.deepEqual(
    ARTIFACT_HISTORY_ROWS.map((r) => r.id),
    ['base-fresh', 'developer-fresh', 'developer-upgraded', 'e2-fresh', 'e2-from-developer-fresh', 'e2-from-developer-upgraded', 'release-e1'],
  );
  assert.equal(E2_INTERMEDIATE_ROWS.length, 2);
});

test('release render equals the independent E1 baseline (helm template, historical values only)', () => {
  for (const release of RELEASE.releases) {
    const out = spawnSync(
      'helm',
      ['template', release.name, release.chartPath, '--namespace', RELEASE.profile.namespaces.observability,
        ...release.valuesPaths.flatMap((f) => ['-f', f]), ...release.helmValueArgs],
      { encoding: 'utf8', maxBuffer: 1 << 28 },
    );
    assert.equal(out.status, 0, out.stderr);
    const baseline = out.stdout
      .split(/^---$/m)
      .map((d) => parseYaml(d))
      .filter(Boolean);
    const actual = RELEASE.documents.filter((d) => release.documents.includes(d));
    assert.deepEqual(actual, baseline, release.name);
  }
  assert.equal(RELEASE.kubeletTrust, undefined);
});

test('panel 108 in overview.json equals OVERVIEW-CONTRACT targets and transformations exactly (20 targets in order)', () => {
  const dash = JSON.parse(readFileSync(join(root, 'dashboards/overview.json'), 'utf8'));
  const panel = dash.panels.find((p) => p.id === CONTRACT.panelId);
  assert.equal(CONTRACT.panelId, 108);
  assert.ok(panel, 'panel 108');
  assert.equal(dash.uid, CONTRACT.dashboardUid);
  assert.equal(panel.targets.length, 20);
  assert.deepEqual(panel.targets, CONTRACT.rows.map((r) => r.target));
  assert.deepEqual(panel.transformations, CONTRACT.transformations);
});

const e2Docs = DEV_E2.documents;
const kindOf = (k) => e2Docs.filter((d) => d.kind === k);
const E2_RULES = [...kindOf('ClusterRole'), ...kindOf('Role')].flatMap((d) =>
  (d.rules ?? []).map((rule) => ({ owner: `${d.kind}/${d.metadata.name}`, ...rule })),
);
const E2_NEW_ROLES = new Set(['obs-kube-state-metrics', 'obs-prometheus-kubelet']);

test('rendered E2 RBAC: no secrets/configmaps read, exec, node proxy, CSR/impersonation or mutation verbs', () => {
  const MUT = ['create', 'update', 'patch', 'delete', 'deletecollection', '*', 'impersonate', 'bind', 'escalate', 'approve', 'sign'];
  const scoped = E2_RULES.filter((r) => E2_NEW_ROLES.has(r.owner.split('/')[1]));
  assert.ok(scoped.length > 0);
  for (const rule of scoped) {
    const res = rule.resources ?? [];
    assert.ok(!res.some((x) => ['secrets', 'configmaps', 'pods/exec', 'pods/attach', 'pods/portforward', 'nodes/proxy', 'certificatesigningrequests', 'certificatesigningrequests/approval', 'users', 'groups', 'serviceaccounts', '*'].includes(x)), `${rule.owner} resources ${res}`);
    assert.ok(!(rule.verbs ?? []).some((v) => MUT.includes(v)), `${rule.owner} verbs ${rule.verbs}`);
    assert.ok(!(rule.nonResourceURLs ?? []).includes('*'), rule.owner);
  }
  // Every E2 ClusterRole/Role (including the E1 Prometheus ones) is free of the forbidden resources.
  for (const rule of E2_RULES) {
    for (const x of rule.resources ?? [])
      assert.ok(!['secrets', 'pods/exec', 'nodes/proxy', 'certificatesigningrequests'].includes(x), `${rule.owner}: ${x}`);
  }
});

test('rendered E2 workloads have no hostPath, hostNetwork, hostPID, hostIPC or privileged containers', () => {
  const pods = e2Docs.flatMap((d) => {
    const t = d.spec?.template?.spec ?? (d.kind === 'Pod' ? d.spec : undefined);
    return t ? [[`${d.kind}/${d.metadata.name}`, t]] : [];
  });
  console.log(`# E2 rendered pod-template workloads inspected: ${pods.length}: ${pods.map((p) => p[0]).join(', ')}`);
  assert.ok(pods.length >= 5);
  for (const [name, spec] of pods) {
    assert.ok(!spec.hostNetwork, `${name} hostNetwork`);
    assert.ok(!spec.hostPID, `${name} hostPID`);
    assert.ok(!spec.hostIPC, `${name} hostIPC`);
    assert.ok(!(spec.volumes ?? []).some((v) => v.hostPath), `${name} hostPath`);
    for (const c of [...(spec.containers ?? []), ...(spec.initContainers ?? [])])
      assert.notEqual(c.securityContext?.privileged, true, `${name}/${c.name} privileged`);
  }
});

test('cross-suite refusal invariant: no ready classification for E2 desired against a non-E2 or absent observation', () => {
  assert.equal(typeof classifyOperationalInventory, 'function');
  assert.equal(typeof observeOperationalObservability, 'function');
  const set = loadOperationalArtifactSet('dev', { kubeletTrust: BINDING, verifyArchive: false });
  const empty = classifyOperationalInventory({ helmReleases: [], resources: {}, ...{} }, set, { artifactId: 'dev-e2' });
  assert.notEqual(empty?.state, 'ready', JSON.stringify(empty)?.slice(0, 300));
});
