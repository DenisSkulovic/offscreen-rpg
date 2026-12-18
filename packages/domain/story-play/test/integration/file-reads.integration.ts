// WVW-R02 T03: `read_file` and `list_files` through the composed writer, one effect per call.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import {
  alice,
  headRow,
  key,
  queryRows,
  seedStory,
  newBaseCollection,
  replaceExecutor,
  type WorkingHarness,
} from '../fixtures/rows.js';
import {
  composeFor,
  profileWithSkills,
  startAttempt,
  type StartedAttempt,
} from '../fixtures/scripted-writer.js';

let fx: StoryPlayFixture;
let admin: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

async function writer() {
  const lore = await newBaseCollection(fx.runtime, alice.userId, {
    'lore/rivers.md': 'The river Alder runs north.\n',
  });
  const pin = await profileWithSkills(fx.runtime, alice.userId, [], key());
  const story = await seedStory(fx, { pin, openingPolicy: 'hold' });
  const started = await startAttempt(fx, story);
  const mission = await composeFor(fx.runtime, started, {
    references: [
      {
        alias: 'lore',
        edition: { collectionId: lore.collectionId, edition: lore.edition },
        authorizeAlias: () => Promise.resolve(undefined),
      },
    ],
  });
  const run = async (name: string, input: Record<string, unknown>) => {
    const effectKey = randomUUID();
    const { outcome } = await mission.bindings.invoke(name, input, {
      effectKey,
      signal: AbortSignal.timeout(15_000),
    });
    return { outcome, effectKey };
  };
  return { started, mission, lore, run };
}

interface EffectQueryRow extends Record<string, unknown> {
  tool_name: string;
  status: string;
  served_observations: { scope: string }[] | null;
  result_digest: string | null;
}

const effects = (started: StartedAttempt, effectKey: string) =>
  queryRows<EffectQueryRow>(
    admin,
    `select tool_name, status, served_observations, result_digest
       from story_play_tool_effect where attempt_id = $1 and effect_key = $2`,
    [started.attemptId, effectKey],
  );

const digestOf = (output: unknown): string =>
  createHash('sha256').update(JSON.stringify(output)).digest('hex');

test('a reference read settles once with the adopted identity and the returned result digest', async () => {
  const w = await writer();
  const { outcome, effectKey } = await w.run('read_file', {
    path: '/reference/lore/lore/rivers.md',
  });
  assert.equal(outcome.kind, 'ok', JSON.stringify(outcome));
  const rows = await effects(w.started, effectKey);
  assert.equal(rows.length, 1);
  const row = headRow(rows, 'effect row');
  assert.equal(row.result_digest, digestOf(outcome.output));
  const served = headRow(row.served_observations ?? [], 'served observations');
  assert.equal(
    served.scope,
    `adoption:${w.lore.collectionId}@${String(w.lore.edition)}`,
  );
  assert.deepEqual(w.mission.tracker.observations(), []);
});

test('a working read permits one edit; a listing permits none and serves nothing', async () => {
  const w = await writer();
  await w.run('write_file', { path: '/story/a.md', content: 'alpha\n' });
  const listing = await w.run('list_files', { path: '/' });
  assert.equal(listing.outcome.kind, 'ok', JSON.stringify(listing.outcome));
  const listed = headRow(
    await effects(w.started, listing.effectKey),
    'listing effect',
  );
  assert.deepEqual(listed.served_observations, []);
  const edit = {
    path: '/story/a.md',
    old_string: 'alpha',
    new_string: 'omega',
  };
  assert.deepEqual((await w.run('edit_file', edit)).outcome, {
    kind: 'recoverable',
    code: 'read-required',
  });
  await w.run('read_file', { path: '/story/a.md' });
  assert.equal((await w.run('edit_file', edit)).outcome.kind, 'ok');
});

test('a root listing under a replaced executor is denied', async () => {
  const w = await writer();
  await replaceExecutor({
    fx,
    storyId: w.started.storyId,
    attemptId: w.started.attemptId,
    owner: { userId: w.started.userId },
  } as WorkingHarness);
  const listing = await w.run('list_files', { path: '/' });
  assert.deepEqual(listing.outcome, {
    kind: 'denied',
    code: 'authority-denied',
    effect: 'none',
  });
  assert.deepEqual(await effects(w.started, listing.effectKey), []);
});
