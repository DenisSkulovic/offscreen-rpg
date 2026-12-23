// Specification: the sealed proposal's texts are read before the publication lock (SP-194, SP-204)
// and the text store's scope states decide what a read or a write may do (SP-204, SP-205).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  createTextEncoding,
  calculateDigest,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import { readSealedTexts } from '../../../src/publication/sealed-texts.js';
import {
  assertStoryLive,
  contentState,
  putText,
  readTexts,
  StoryErased,
} from '../../../src/text.js';
import { PASSAGE_UNITS, type Proposal } from '../../../src/schemas/proposal.js';

const textStore = createTextStore();

const textEncoding = createTextEncoding();

const STORY = '00000000-0000-4000-8000-000000000001';
const STEP = '00000000-0000-4000-8000-000000000002';
const TEXT_ID = '00000000-0000-4000-8000-000000000003';

const proposalOf = (
  passage: { text: string } | { file: string },
  files: string[] = [],
): Proposal => ({
  passage,
  options: [],
  publish: files.map((file) => ({ file, path: file, spoiler: false })),
  remove: [],
  atHand: [],
});

async function chainRow(text: string, erased = false) {
  const frame = await textEncoding.encodeFull(text);
  return {
    target: TEXT_ID,
    id: TEXT_ID,
    digest: calculateDigest(text),
    base_id: null,
    encoding: frame.encoding,
    payload: erased ? null : frame.payload,
    erased_at: erased ? '2026-01-01' : null,
  };
}

/** The state of the story's text scope. */
const scopeState = (erased: boolean): ExpectedStatement => ({
  statement: 'from text_scope where id = $1',
  values: [STORY],
  answer: [{ erased }],
});

/** A store holding one workspace revision per path (or none), and the given chain rows. */
function storeWith(
  revisionTextId: string | null | undefined,
  chain: Record<string, unknown>[],
) {
  return scriptedDatabase([
    {
      statement: 'from "story_workspace_revision" where',
      values: [STEP],
      answer: revisionTextId === undefined ? [] : [{ textId: revisionTextId }],
      optional: true,
    },
    {
      statement: 'with recursive c(',
      values: [STORY, [TEXT_ID]],
      answer: chain,
      optional: chain.length === 0,
    },
  ]);
}

it('SP-194: a sealed proposal reads its passage and published files from the text store', async () => {
  const { db } = storeWith(TEXT_ID, [await chainRow('from the store')]);
  const sealed = await readSealedTexts(
    db,
    { id: STEP, storyId: STORY },
    proposalOf({ file: 'p.md' }, ['a.md']),
  );
  assert.equal(sealed.passage.text, 'from the store');
  assert.deepEqual([...sealed.files], [['a.md', 'from the store']]);
});

it('SP-61: a file named with a leading slash or "./" is read at its workspace path, and kept by the name it was given', async () => {
  const revision = (path: string): ExpectedStatement => ({
    statement: '"story_workspace_revision"."path" = $2',
    values: [STEP, path],
    answer: [{ textId: TEXT_ID }],
  });
  const { db } = scriptedDatabase([
    revision('p.md'),
    revision('notes/a.md'),
    {
      statement: 'with recursive c(',
      values: [STORY, [TEXT_ID]],
      answer: [await chainRow('from the store')],
    },
  ]);
  const { files } = await readSealedTexts(
    db,
    { id: STEP, storyId: STORY },
    proposalOf({ file: '/p.md' }, ['./notes/a.md']),
  );
  assert.deepEqual([...files], [['./notes/a.md', 'from the store']]);
});

it('SP-194: a passage given inline is not read from the store', async () => {
  const { db, statements } = storeWith(undefined, []);
  const sealed = await readSealedTexts(
    db,
    { id: STEP, storyId: STORY },
    proposalOf({ text: 'inline' }),
  );
  assert.equal(sealed.passage.text, 'inline');
  assert.equal(statements.length, 0);
});

it('SP-194: a passage over the length limit is refused, inline or as a file', async () => {
  const long = 'x'.repeat(PASSAGE_UNITS + 1);
  const inline = storeWith(undefined, []);
  await assert.rejects(
    readSealedTexts(
      inline.db,
      { id: STEP, storyId: STORY },
      proposalOf({ text: long }),
    ),
    /passage length limit/,
  );
  const file = storeWith(TEXT_ID, [await chainRow(long)]);
  await assert.rejects(
    readSealedTexts(
      file.db,
      { id: STEP, storyId: STORY },
      proposalOf({ file: 'p.md' }),
    ),
    /passage length limit/,
  );
});

it('SP-204: a sealed file of an erased story is StoryErased', async () => {
  const { db } = storeWith(TEXT_ID, [await chainRow('gone', true)]);
  await assert.rejects(
    readSealedTexts(
      db,
      { id: STEP, storyId: STORY },
      proposalOf({ text: 'x' }, ['a.md']),
    ),
    StoryErased,
  );
});

it('SP-164: a sealed file with no revision, no text or an unreadable text is an error', async () => {
  for (const [revision, chain] of [
    [undefined, []],
    [null, []],
    [TEXT_ID, []],
  ] as const) {
    const { db } = storeWith(revision, [...chain]);
    await assert.rejects(
      readSealedTexts(
        db,
        { id: STEP, storyId: STORY },
        proposalOf({ text: 'x' }, ['a.md']),
      ),
      /not readable/,
    );
  }
});

it('SP-164: the store states read as present, erased or corrupt', async () => {
  const present = storeWith(null, [await chainRow('hello')]);
  assert.deepEqual(
    [...(await readTexts(present.db, STORY, [TEXT_ID]))],
    [[TEXT_ID, { state: 'present', text: 'hello' }]],
  );
  const erased = storeWith(null, [await chainRow('gone', true)]);
  assert.equal(
    (await readTexts(erased.db, STORY, [TEXT_ID])).get(TEXT_ID)?.state,
    'erased',
  );
  const missing = storeWith(null, []);
  const state = (await readTexts(missing.db, STORY, [TEXT_ID])).get(TEXT_ID);
  assert.equal(state?.state, 'missing');
  assert.equal(contentState(state), 'corrupt');
  assert.equal(contentState(undefined), 'corrupt');
  assert.equal(contentState({ state: 'present', text: '' }), 'present');
  assert.equal(contentState({ state: 'erased' }), 'erased');
});

it('SP-204: a live story stores a text and returns its id; an erased one throws StoryErased', async () => {
  const prepared = await textStore.prepareText('a passage');
  for (const erased of [false, true]) {
    const { db, statements } = scriptedDatabase([
      { statement: 'insert into text_scope', values: [STORY] },
      scopeState(erased),
      { statement: 'insert into "stored_text"', values: [STORY] },
    ]);
    const outcome = db.transaction((tx) => putText(tx, STORY, prepared));
    if (erased) {
      await assert.rejects(outcome, StoryErased);
    } else {
      assert.match(await outcome, /^[0-9a-f-]{36}$/);
    }
    assert.ok(
      statements.some((s) => s.text.includes('insert into "stored_text"')),
    );
  }
});

it('SP-205: work on an erased story stops at the liveness check, and a live one proceeds', async () => {
  for (const erased of [false, true]) {
    const { db } = scriptedDatabase([scopeState(erased)]);
    const check = db.transaction((tx) => assertStoryLive(tx, STORY));
    if (erased) {
      await assert.rejects(check, StoryErased);
    } else {
      await check;
    }
  }
});
