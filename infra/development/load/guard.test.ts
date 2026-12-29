import { expect, test } from 'vitest';

import { refuseForeignServer } from './guard.ts';

const OWN = 'storyhand-load-1a2b3c4d';

test('DEV-72 accepts the server it has started itself', () => {
  expect(() => {
    refuseForeignServer(OWN, OWN);
  }).not.toThrow();
});

test.each([
  ['a server with no name, as the development database', '', OWN],
  ['the server of another checkout', 'storyhand-load-ffffffff', OWN],
  ['no server started', OWN, undefined],
  ['a name that it does not give', 'main', 'main'],
])('DEV-72 refuses %s', (_case, cluster, started) => {
  expect(() => {
    refuseForeignServer(cluster, started);
  }).toThrow('refuses');
});
