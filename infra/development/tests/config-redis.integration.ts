// The generated access list, judged by a real Redis: what the application's user may do with it.
// Needs CACHE_TEST_ADMIN_URL (scripts/test-services.sh) and the built `@offscreen/cache`.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { afterAll, beforeAll, test } from 'vitest';
import { createRedisClient } from '../../../packages/foundation/cache/dist/index.js';
import type { RedisClient } from '../../../packages/foundation/cache/dist/index.js';
import { setupService } from '../config/services.ts';
import { dbOnly, read } from './config.fixture.ts';

// Users belong to the server, which other suites share: the rules go to a user of this file's own.
const user = `dev-acl-test-${randomBytes(4).toString('hex')}`;
let admin: RedisClient;

beforeAll(async () => {
  const url = process.env.CACHE_TEST_ADMIN_URL;
  assert.ok(
    url,
    'CACHE_TEST_ADMIN_URL is missing; run scripts/test-services.sh',
  );
  const dir = dbOnly();
  setupService(dir, 'redis', '16379');
  const acl = read(dir, join('.offscreen-dev-runtime', 'redis', 'users.acl'));
  const rules = /^user cache (.+)$/m.exec(acl)?.[1]?.split(' ');
  assert.ok(rules);
  admin = createRedisClient(url, () => undefined);
  await admin.connect();
  await admin.sendCommand(['ACL', 'SETUSER', user, 'reset', ...rules]);
});

afterAll(async () => {
  await admin.sendCommand(['ACL', 'DELUSER', user]);
  admin.destroy();
});

/** Redis's own verdict on a command of the user, without running it. */
const verdict = (...command: string[]) =>
  admin.sendCommand(['ACL', 'DRYRUN', user, ...command]);

test.each([
  ['PUBLISH', 'story:one:hint', 'x'],
  ['SUBSCRIBE', 'story:one:hint'],
  ['PSUBSCRIBE', 'story:*:hint'],
])(
  'DEV-15 the application may use the story change-notice channels: %s',
  async (...command) => {
    assert.equal(await verdict(...command), 'OK');
  },
);

test.each([
  ['PUBLISH', 'story:one:other', 'x'],
  ['SUBSCRIBE', 'another-channel'],
  ['PSUBSCRIBE', '*'],
])(
  'DEV-15 the application may use no other channel: %s %s',
  async (...command) => {
    const refusal = await verdict(...command);
    assert.ok(typeof refusal === 'string');
    assert.match(refusal, /no permissions.*channel/i);
  },
);
