import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import {
  assertOutputPath,
  readKubeconfigFromEnvironment,
  runCli,
  selectContext,
  writeKubeconfigFile,
} from './headlamp-kubeconfig.mjs';
import { CONTEXT_NAME } from './stack-pins.mjs';

const tempDirs = [];
const tempDir = (prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

const KUBECONFIG = `apiVersion: v1
kind: Config
clusters:
- cluster:
    certificate-authority-data: AAAA
    server: https://127.0.0.1:6443
  name: kind-x
- cluster:
    server: https://other:6443
  name: other
contexts:
- context:
    cluster: kind-x
    user: kind-x
  name: ${CONTEXT_NAME}
- context:
    cluster: other
    user: other
  name: other
current-context: other
preferences: {}
users:
- name: kind-x
  user:
    client-certificate-data: BBBB
    client-key-data: CCCC
- name: other
  user:
    token: secret
`;

test('only the selected context, its cluster and its user survive', () => {
  const out = selectContext(KUBECONFIG, CONTEXT_NAME);
  assert.equal(
    out,
    `apiVersion: v1
kind: Config
clusters:
- cluster:
    certificate-authority-data: AAAA
    server: "https://127.0.0.1:6443"
  name: kind-x
contexts:
- context:
    cluster: kind-x
    user: kind-x
  name: ${CONTEXT_NAME}
users:
- name: kind-x
  user:
    client-certificate-data: BBBB
    client-key-data: CCCC
current-context: ${CONTEXT_NAME}
`,
  );
  assert.ok(!out.includes('secret'));
});

test('a missing context or a dangling reference is an error', () => {
  assert.throws(
    () => selectContext(KUBECONFIG, 'nope'),
    /Context not found: nope/,
  );
  const dangling = KUBECONFIG.replace(
    'user: kind-x\n  name',
    'user: gone\n  name',
  );
  assert.throws(
    () => selectContext(dangling, CONTEXT_NAME),
    /missing cluster or user/,
  );
  assert.throws(
    () =>
      selectContext('contexts:\n- context:\n    bad line\n  name: a\n', 'a'),
    /Invalid kubeconfig line/,
  );
});

test('the output path must be non-empty and outside the repository', () => {
  assert.throws(() => assertOutputPath('  ', '/repo'), /must not be empty/);
  assert.throws(
    () => assertOutputPath('/repo', '/repo'),
    /inside the repository/,
  );
  assert.throws(
    () => assertOutputPath('/repo/a/b', '/repo'),
    /inside the repository/,
  );
  assert.doesNotThrow(() => assertOutputPath('/repository/a', '/repo'));
  assert.doesNotThrow(() => assertOutputPath('/elsewhere/a', '/repo'));
});

test('the file is written privately, creating its directory', () => {
  const dir = tempDir('headlamp-');
  const target = join(dir, 'sub', 'config');
  writeKubeconfigFile(target, 'x\n', '/repo');
  assert.equal(readFileSync(target, 'utf8'), 'x\n');
  assert.equal(statSync(target).mode & 0o777, 0o600);
});

/** Puts a stub kubectl first on PATH for the duration of the callback. */
function withStubKubectl(script, body) {
  const bin = tempDir('kubectl-stub-');
  const stub = join(bin, 'kubectl');
  writeFileSync(stub, `#!/bin/sh\n${script}\n`);
  chmodSync(stub, 0o755);
  const saved = process.env.PATH;
  process.env.PATH = `${bin}:${saved}`;
  try {
    return body(bin);
  } finally {
    process.env.PATH = saved;
  }
}

function capture(body) {
  const lines = { out: [], err: [] };
  const { log, error } = console;
  console.log = (...a) => lines.out.push(a.join(' '));
  console.error = (...a) => lines.err.push(a.join(' '));
  try {
    return { ...lines, result: body() };
  } finally {
    console.log = log;
    console.error = error;
  }
}

test('kubectl output is read for the named context, failures carry the detail', () => {
  withStubKubectl(`printf '%s ' "$@" >&2; printf 'cfg'`, () => {
    assert.equal(readKubeconfigFromEnvironment('c'), 'cfg');
  });
  withStubKubectl(`echo boom >&2; exit 1`, () => {
    assert.throws(() => readKubeconfigFromEnvironment('c'), /boom/);
  });
  withStubKubectl(`exit 1`, () => {
    assert.throws(
      () => readKubeconfigFromEnvironment('c'),
      /kubectl config view failed for c/,
    );
  });
});

test('the command exports a minified kubeconfig to the chosen path', () => {
  const dir = tempDir('headlamp-cli-');
  const out = join(dir, 'kc');
  const kubeconfigFile = join(dir, 'source');
  writeFileSync(kubeconfigFile, KUBECONFIG);
  withStubKubectl(`cat "${kubeconfigFile}"`, () => {
    const run = capture(() => runCli(['--out', out]));
    assert.equal(run.result, 0);
    assert.match(run.out[0], /Wrote Headlamp kubeconfig to /);
  });
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.ok(
    readFileSync(out, 'utf8').includes(`current-context: ${CONTEXT_NAME}`),
  );
});

test('the command refuses bad arguments, other contexts and repository paths', () => {
  assert.equal(capture(() => runCli(['--help'])).result, 0);
  const cases = [
    [['--bogus'], /Unknown argument: --bogus/],
    [['--context', 'other'], /Only context .* is allowed/],
    [['--out', ''], /must not be empty/],
    [['--out', join(process.cwd(), 'x')], /inside the repository/],
  ];
  for (const [argv, pattern] of cases) {
    const run = capture(() => runCli(argv));
    assert.equal(run.result, 1, argv.join(' '));
    assert.match(run.err[0], pattern);
  }
});

test('kubectl and selection failures exit 1 and write nothing', () => {
  const out = join(tempDir('headlamp-fail-'), 'kc');
  withStubKubectl(`echo bad >&2; exit 2`, () => {
    const run = capture(() => runCli(['--out', out]));
    assert.equal(run.result, 1);
    assert.match(run.err[0], /bad/);
  });
  withStubKubectl(`printf 'apiVersion: v1\\n'`, () => {
    const run = capture(() => runCli(['--out', out]));
    assert.equal(run.result, 1);
    assert.match(run.err[0], /Context not found/);
  });
  assert.equal(existsSync(out), false);
});
