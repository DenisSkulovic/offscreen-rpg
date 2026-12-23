// Specification: what publishing reads of a step's workspace before the publication lock: the text id
// of the newest revision at a path (SP-61, SP-194).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { PublicationRepository } from '../../../src/writing/publication/publication.repository.js';

const STEP = '00000000-0000-4000-8000-000000000002';
const TEXT_ID = '00000000-0000-4000-8000-000000000003';

/** A repository over one workspace revision (or none) of the path. */
interface FileTexts {
  findFileTextId(stepId: string, path: string): Promise<string | undefined>;
}

function recordsOver(
  revisionTextId: string | null | undefined,
  path = 'a.md',
): FileTexts {
  const { db } = scriptedDatabase([
    {
      statement: 'from "story_workspace_revision" where',
      values: [STEP, path],
      answer: revisionTextId === undefined ? [] : [{ textId: revisionTextId }],
    },
  ]);
  return new PublicationRepository(db, () => new Date(0));
}

it('SP-61 SP-194: a file named with a leading slash or "./" is read at its workspace path', async () => {
  for (const name of ['a.md', '/a.md', './a.md']) {
    const records = recordsOver(TEXT_ID);
    assert.equal(await records.findFileTextId(STEP, name), TEXT_ID);
  }
});

it('SP-164: a path with no revision, or a deleted one, has no text id', async () => {
  for (const revision of [undefined, null]) {
    const records = recordsOver(revision);
    assert.equal(await records.findFileTextId(STEP, 'a.md'), undefined);
  }
});
