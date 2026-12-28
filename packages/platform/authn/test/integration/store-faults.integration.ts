// What a sign-in or a sign-out leaves behind when PostgreSQL refuses one of its writes. Each case puts
// a trigger on the store, so each has a store of its own.
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createAuthnServices } from '../../src/authn.module.js';
import { captureOutput } from '../fixtures/captured-output.js';
import { SENTINEL } from '../fixtures/github.js';
import type { Client, Instance } from './fixture.js';
import {
  client,
  codeOf,
  CONFIG,
  count,
  instance,
  Jar,
  ORIGIN,
  sessions,
  sql,
  tokenOf,
  useNativeStore,
  users,
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(
  () => {
    auth = instance();
    github = client(auth);
  },
  { forEach: 'case' },
);

/** Runs `effect` before every `write`, until the returned function takes it away. */
async function onEach(
  write:
    | 'INSERT ON account'
    | 'INSERT ON session'
    | 'DELETE ON session'
    | 'DELETE ON verification',
  effect: string,
) {
  await sql(
    `CREATE FUNCTION fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ${effect}; END $$`,
  );
  await sql(
    `CREATE TRIGGER fault BEFORE ${write} FOR EACH ROW EXECUTE FUNCTION fault()`,
  );
  return () => sql('DROP FUNCTION fault() CASCADE');
}
const RAISE = `RAISE EXCEPTION '${SENTINEL}'`;
const person = { id: 110, email: 'a110@example.test' };
/** A host logger that keeps what it is told at either level. */
function recording(calls: unknown[]) {
  const keep = (...call: unknown[]) => void calls.push(call);
  return { warn: keep, error: keep };
}
async function kindOf(jar: Jar): Promise<string> {
  const read = await auth.sessions.resolveSession(
    new Headers({ cookie: jar.header() }),
  );
  return read.kind;
}

/** What the host is told when a signed-in person's session is read over a new pool. */
async function readOverNewPool(jar: Jar) {
  const warnings: unknown[] = [];
  const read = await instance(recording(warnings)).sessions.resolveSession(
    new Headers({ cookie: jar.header() }),
  );
  return { kind: read.kind, warnings };
}

test.each([
  {
    fault: 'a refused statement',
    make: () => sql('REVOKE ALL ON session FROM game_runtime'),
    code: '42501',
  },
  {
    fault: 'a server with too many connections',
    make: () =>
      sql(`DO $$ BEGIN EXECUTE format(
        'ALTER DATABASE %I CONNECTION LIMIT 0', current_database()); END $$`),
    code: '53300',
  },
])(
  'AN-108 $fault makes a read unavailable and is logged as $code',
  async ({ make, code }) => {
    const { jar } = await github.signIn(person);
    await make();

    const read = await readOverNewPool(jar);

    assert.deepEqual(read, {
      kind: 'unavailable',
      warnings: [[{ code }, 'session not read']],
    });
  },
);

test('AN-108 a refused socket makes a read unavailable and is logged as no_connection', async () => {
  const { jar } = await github.signIn(person);
  const warnings: unknown[] = [];
  // Nothing listens on port 1.
  const nowhere = createDatabase(
    readDatabaseConfig({ DATABASE_URL: 'postgres://x:y@127.0.0.1:1/none' }),
    () => undefined,
  );
  const { sessions } = createAuthnServices(
    nowhere.db,
    CONFIG,
    recording(warnings),
  );

  const read = await sessions.resolveSession(
    new Headers({ cookie: jar.header() }),
  );
  await nowhere.close();

  assert.deepEqual(read, { kind: 'unavailable' });
  assert.deepEqual(warnings, [[{ code: 'no_connection' }, 'session not read']]);
});

test('AN-14 AN-44 when the association cannot be stored, neither it nor the user is, and nothing is printed', async () => {
  await onEach('INSERT ON account', RAISE);
  const {
    result: { response },
    output,
  } = await captureOutput(() => github.signIn(person));
  assert.equal(output, '');
  assert.match(response.headers.get('location') ?? '', /[?&]error=/);
  assert.equal(await users(person.email), 0);
  assert.equal(await count('SELECT count(*)::int n FROM session'), 0);
});

test('AN-15 AN-16 AN-44 when the session cannot be stored the callback rejects in silence, and the next sign-in reaches the user it made', async () => {
  const repair = await onEach('INSERT ON session', RAISE);
  const jar = new Jar();
  const { callbackPath } = await github.authorize(person, jar);
  const { output } = await captureOutput(() =>
    assert.rejects(github.callback(jar, callbackPath)),
  );
  assert.equal(output, '');
  assert.equal(await users(person.email), 1);
  await repair();
  const later = await github.signIn(person);
  assert.equal(await kindOf(later.jar), 'authenticated');
  assert.equal(await users(person.email), 1);
});

test('AN-28 a sign-out whose session is still there answers 503 and keeps the cookie, and a retry succeeds', async () => {
  const { jar } = await github.signIn(person);
  // PostgreSQL reports success and deletes nothing.
  const repair = await onEach('DELETE ON session', 'RETURN NULL');
  const refused = await github.signOut(jar);
  assert.equal(refused.status, 503);
  assert.equal(await codeOf(refused), 'SIGN_OUT_UNAVAILABLE');
  assert.deepEqual(refused.headers.getSetCookie(), []);
  assert.equal(await kindOf(jar), 'authenticated');
  await repair();
  assert.equal((await github.signOut(jar)).status, 200);
  assert.equal(await sessions(tokenOf(jar)), 0);
});

test('AN-84 a sign-in succeeds with one warning when an expired session cannot be deleted', async () => {
  const { jar } = await github.signIn(person);
  await sql(
    `UPDATE session SET expires_at = now() - interval '1 minute' WHERE token = '${tokenOf(jar)}'`,
  );
  await onEach('DELETE ON session', RAISE);
  const warnings: unknown[] = [];
  auth = instance(recording(warnings));
  const later = await client(auth).signIn(person);
  assert.equal(await kindOf(later.jar), 'authenticated');
  assert.deepEqual(warnings, [[{}, 'expired sign-in records not removed']]);
});

test('AN-84 a sign-in succeeds with one warning when expired OAuth state cannot be deleted', async () => {
  await sql(
    `
  INSERT INTO
    verification (id, identifier, value, expires_at, updated_at)
  VALUES
    (
      'stale',
      'stale',
      'x',
      now() - interval '1 minute',
      now()
    )
`,
  );
  await onEach(
    'DELETE ON verification',
    `IF OLD.id = 'stale' THEN ${RAISE}; END IF; RETURN OLD`,
  );
  const warnings: unknown[] = [];
  auth = instance(recording(warnings));
  const { jar } = await client(auth).signIn(person);
  assert.equal(await kindOf(jar), 'authenticated');
  assert.deepEqual(warnings, [[{}, 'expired sign-in records not removed']]);
});

test('AN-105 a new user that cannot be stored leaves the host one error', async () => {
  await onEach('INSERT ON account', RAISE);
  const errors: unknown[] = [];
  auth = instance(recording(errors));
  const { response } = await client(auth).signIn(person);
  assert.equal(
    response.headers.get('location'),
    `${ORIGIN}/sign-in?error=signin`,
  );
  assert.deepEqual(errors, [
    [{}, 'sign-in failed: the new user was not stored'],
  ]);
});

test.each([{ table: 'verification' }, { table: 'account' }])(
  'AN-16 AN-44 a callback that cannot read `$table` rejects in silence',
  async ({ table }) => {
    const jar = new Jar();
    const { callbackPath } = await github.authorize(person, jar);
    await sql(`ALTER TABLE ${table} RENAME TO gone`);
    const { output } = await captureOutput(() =>
      assert.rejects(github.callback(jar, callbackPath)),
    );
    assert.equal(output, '');
  },
);
