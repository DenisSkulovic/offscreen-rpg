// Specification: what publishing reads of a step's workspace before the publication lock, and what a
// store that no longer holds it answers (SP-61, SP-164, SP-194, SP-204).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  createTextEncoding,
  calculateDigest,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import { StoryErased } from '../../../src/story/story-play.errors.js';
import { PublicationRepository } from '../../../src/writing/publication/publication.repository.js';

const textEncoding = createTextEncoding();

const STORY = '00000000-0000-4000-8000-000000000001';
const STEP = '00000000-0000-4000-8000-000000000002';
const TEXT_ID = '00000000-0000-4000-8000-000000000003';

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

/** A repository over one workspace revision (or none) of the path, and the given chain rows. */
function storeWith(
  revisionTextId: string | null | undefined,
  chain: Record<string, unknown>[],
  path = 'a.md',
) {
  const { db, statements } = scriptedDatabase([
    {
      statement: 'from "story_workspace_revision" where',
      values: [STEP, path],
      answer: revisionTextId === undefined ? [] : [{ textId: revisionTextId }],
    },
    {
      statement: 'with recursive c(',
      values: [STORY, [TEXT_ID]],
      answer: chain,
      optional: chain.length === 0,
    },
  ]);
  const records = new PublicationRepository(
    db,
    () => new Date(0),
    createTextStore(),
  );
  return { records, statements };
}

const step = { id: STEP, storyId: STORY };

it('SP-61 SP-194: a file named with a leading slash or "./" is read at its workspace path', async () => {
  for (const name of ['a.md', '/a.md', './a.md']) {
    const { records } = storeWith(TEXT_ID, [await chainRow('from the store')]);
    assert.equal(await records.readFile(step, name), 'from the store');
  }
});

it('SP-204: a sealed file of an erased story is StoryErased', async () => {
  const { records } = storeWith(TEXT_ID, [await chainRow('gone', true)]);
  await assert.rejects(records.readFile(step, 'a.md'), StoryErased);
});

it('SP-164: a sealed file with no revision, no text or an unreadable text is an error', async () => {
  for (const revision of [undefined, null, TEXT_ID]) {
    const { records } = storeWith(revision, []);
    await assert.rejects(records.readFile(step, 'a.md'), /not readable/);
  }
});
