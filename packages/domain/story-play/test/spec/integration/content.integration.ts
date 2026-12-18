// Specification: text storage, SP-130 (erasure of content), SP-164 (present, empty, erased
// and corrupt content are distinct) and SP-165 (access paths are indexed), on the
// `story_text` table. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { Client } from 'pg';
import { eraseStoryTexts } from '../../../src/renewal/content/erase.js';
import { readTexts } from '../../../src/renewal/content/read.js';
import { prepareText, putText } from '../../../src/renewal/content/write.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { seedStory } from '../../fixtures/rows.js';

let fx: StoryPlayFixture;
let admin: Client;
let storyId: string;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
  storyId = (await seedStory(fx)).storyId;
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

const prose = (lines: number, salt = 0) =>
  Array.from(
    { length: lines },
    (_, i) =>
      `Line ${String(i)}: the quick brown fox ${String((i * 7919 + salt) % 1000)} jumps over the lazy dog.`,
  ).join('\n');

async function store(
  text: string,
  base?: { id: string; text: string },
  story = storyId,
): Promise<string> {
  const prepared = await prepareText(text, base);
  return fx.runtime.transaction((tx) => putText(tx, story, prepared));
}

const read = (id: string, story = storyId) =>
  fx.runtime.transaction(async (tx) =>
    (await readTexts(tx, story, [id])).get(id),
  );

describe('the four states of stored text', () => {
  it('SP-164 reads a stored text as present, exactly as written', async () => {
    const id = await store('The river runs uphill.');
    assert.deepEqual(await read(id), {
      state: 'present',
      text: 'The river runs uphill.',
    });
  });

  it('SP-164 reads an empty text as present and empty, distinct from erased and corrupt', async () => {
    const id = await store('');
    assert.deepEqual(await read(id), { state: 'present', text: '' });
  });

  it('SP-164 reads an id with no row as corrupt, never as empty', async () => {
    assert.deepEqual(await read(randomUUID()), { state: 'corrupt' });
  });

  it('SP-164 reads a text of another story as corrupt for this story', async () => {
    const other = (await seedStory(fx)).storyId;
    const id = await store('Elsewhere.', undefined, other);
    assert.deepEqual(await read(id), { state: 'corrupt' });
  });

  it('SP-164 reads a damaged payload as corrupt and substitutes nothing', async () => {
    const id = await store('Intact until damaged.');
    await admin.query(
      `update story_text set payload = '\\x00ff00'::bytea where id = $1`,
      [id],
    );
    assert.deepEqual(await read(id), { state: 'corrupt' });
  });
});

describe('versions of a text', () => {
  it('stores an edit as a delta of its base and reads both exactly', async () => {
    const first = prose(400);
    const second = `${first}\nOne more line.`;
    const baseId = await store(first);
    const editId = await store(second, { id: baseId, text: first });
    const [row] = (
      await admin.query<{
        encoding: string;
        base_id: string | null;
        depth: number;
      }>(`select encoding, base_id, depth from story_text where id = $1`, [
        editId,
      ])
    ).rows;
    assert.deepEqual(row, {
      encoding: 'zstd-delta',
      base_id: baseId,
      depth: 1,
    });
    assert.deepEqual(await read(editId), { state: 'present', text: second });
    assert.deepEqual(await read(baseId), { state: 'present', text: first });
  });

  it('stores a full frame when the base text given is not the stored base', async () => {
    const baseId = await store('Stored base.');
    const editId = await store('Edited.', {
      id: baseId,
      text: 'Some other text.',
    });
    const [row] = (
      await admin.query<{ base_id: string | null }>(
        `select base_id from story_text where id = $1`,
        [editId],
      )
    ).rows;
    assert.equal(row?.base_id, null);
    assert.deepEqual(await read(editId), { state: 'present', text: 'Edited.' });
  });
});

describe('erasing a story’s text', () => {
  it('SP-130 reads every text of the story as erased, holds no trace of it, and leaves other stories alone', async () => {
    const mine = (await seedStory(fx)).storyId;
    const other = (await seedStory(fx)).storyId;
    const marker = `marker${randomUUID().replaceAll('-', '')}`;
    const body = `${prose(200)}\n${marker}`;
    const baseId = await store(body, undefined, mine);
    const editId = await store(
      `${body}\nMore.`,
      { id: baseId, text: body },
      mine,
    );
    const kept = await store('Another story’s text.', undefined, other);

    const erased = await fx.runtime.transaction((tx) =>
      eraseStoryTexts(tx, mine),
    );
    assert.equal(erased, 2);

    for (const id of [baseId, editId]) {
      assert.deepEqual(await read(id, mine), { state: 'erased' });
    }
    assert.deepEqual(await read(kept, other), {
      state: 'present',
      text: 'Another story’s text.',
    });
    const traces = await admin.query(
      `select 1 from story_text x where x.story_id = $1 and x::text like $2`,
      [mine, `%${marker}%`],
    );
    assert.equal(traces.rowCount, 0);
    assert.equal(
      await fx.runtime.transaction((tx) => eraseStoryTexts(tx, mine)),
      0,
      'an erased text is never erased again or revived',
    );
  });

  it('SP-161 the runtime role cannot delete a text or change it except by erasure', async () => {
    const id = await store('Protected.');
    await assert.rejects(
      fx.runtime.execute(`delete from story_text where id = '${id}'`),
    );
    await assert.rejects(
      fx.runtime.execute(
        `update story_text set digest = repeat('0', 64) where id = '${id}'`,
      ),
    );
  });
});

describe('access paths', () => {
  it('SP-165 every access path of the new tables has its index', async () => {
    const { rows } = await admin.query<{ indexname: string }>(
      `select indexname from pg_indexes where schemaname = 'public'
         and tablename like 'story\\_%'`,
    );
    const names = new Set(rows.map((r) => r.indexname));
    for (const name of [
      'story_passage_pkey',
      'story_passage_story_id_number_desc_idx',
      'story_choice_pkey',
      'story_step_story_id_base_key',
      'story_attempt_step_id_number_key',
      'story_attempt_operation_id_idx',
      'story_attempt_one_non_final_idx',
      'story_attempt_recovery_idx',
      'story_model_call_attempt_id_state_idx',
      'story_tool_call_pkey',
      'story_workspace_revision_pkey',
      'story_workspace_revision_step_id_revision_idx',
      'story_document_class_pkey',
    ]) {
      assert.ok(names.has(name), `missing index ${name}`);
    }
  });
});
