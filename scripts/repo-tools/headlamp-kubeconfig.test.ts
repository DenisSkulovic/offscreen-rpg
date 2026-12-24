import { join } from 'node:path';
import process from 'node:process';
import { expect, test, vi } from 'vitest';
import { parse } from 'yaml';

import { runCli, selectContext } from './headlamp-kubeconfig.ts';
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
  expect(parse(selectContext(KUBECONFIG, CONTEXT_NAME))).toEqual({
    apiVersion: 'v1',
    kind: 'Config',
    clusters: [
      {
        cluster: {
          'certificate-authority-data': 'AAAA',
          server: 'https://127.0.0.1:6443',
        },
        name: 'kind-x',
      },
    ],
    contexts: [
      { context: { cluster: 'kind-x', user: 'kind-x' }, name: CONTEXT_NAME },
    ],
    users: [
      {
        name: 'kind-x',
        user: {
          'client-certificate-data': 'BBBB',
          'client-key-data': 'CCCC',
        },
      },
    ],
    'current-context': CONTEXT_NAME,
  });
});

test('the command explains itself when asked', () => {
  const said = vi.spyOn(console, 'log').mockReturnValue();
  expect(runCli(['--help'])).toBe(0);
  expect(said).toHaveBeenCalledWith(expect.stringContaining('Usage:'));
});

test.each([
  ['an unknown argument', ['--bogus'], /Unknown argument: --bogus/],
  ['another context', ['--context', 'other'], /Only context .* is allowed/],
  ['an empty path', ['--out', ''], /must not be empty/],
  [
    'a path in the repository',
    ['--out', join(process.cwd(), 'x')],
    /inside the repository/,
  ],
])('the command refuses %s', (_, argv, reason) => {
  const said = vi.spyOn(console, 'error').mockReturnValue();
  expect(runCli(argv)).toBe(1);
  expect(said).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(reason));
});
