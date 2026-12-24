import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { runCli, selectContext } from './headlamp-kubeconfig.mjs';
import { CONTEXT_NAME } from './stack-pins.mjs';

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
