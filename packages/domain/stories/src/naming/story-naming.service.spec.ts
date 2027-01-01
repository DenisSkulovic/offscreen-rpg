import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { alice, member, steps, storyId } from '../../test/fixtures/scripted.js';
import { story } from '../db/stories.table.js';
import { MemberRepository } from '../members/member.repository.js';
import { StoryRepository } from '../story/story.repository.js';
import { StoryNamingService } from './story-naming.service.js';

const service = new StoryNamingService(
  new StoryRepository(),
  new MemberRepository(),
);

const locked = (exists: boolean): ExpectedStatement => ({
  statement: 'from "story" where',
  values: [storyId],
  answer: storedRows(exists ? [storedRow(story, { title: 'A lamp' })] : []),
});

const rename = (facts: ExpectedStatement[], fields: object = {}) => {
  const scripted = scriptedDatabase(facts);
  const result = service.rename(scripted.db, alice, {
    storyId,
    title: ' The keeper ',
    replaces: 'A lamp',
    ...fields,
  });
  return { result, statements: scripted.statements };
};

const administrator = [locked(true), member('alice', [true, true, true])];

test('STY-41 STY-79 an administrator renames the story they saw, under its lock, without the white space around', async () => {
  const { result, statements } = rename([
    ...administrator,
    { statement: 'update "story"', values: ['The keeper', storyId] },
  ]);
  assert.deepEqual(await result, { kind: 'renamed', title: 'The keeper' });
  assert.match(statements[1]?.text ?? '', /for no key update/);
  assert.deepEqual(steps(statements), [
    'begin',
    'select story for no key update',
    'select story_member',
    'update story',
    'commit',
  ]);
});

test('STY-79 a title that is there already is the answer, and one renamed in the meantime is stale', async () => {
  const same = rename(administrator, { title: 'A lamp', replaces: 'Older' });
  assert.deepEqual(await same.result, { kind: 'renamed', title: 'A lamp' });
  const stale = rename(administrator, { replaces: 'Older' });
  assert.deepEqual(await stale.result, {
    kind: 'stale-title',
    title: 'A lamp',
  });
});

test('STY-44 STY-79 a missing story, a stranger and a member who does not administer are answered alike', async () => {
  for (const facts of [
    [locked(false)],
    [locked(true), member('alice')],
    [locked(true), member('alice', [false, true, true])],
  ]) {
    assert.deepEqual(await rename(facts).result, { kind: 'not-available' });
  }
});

test('STY-87 an erased story is not renamed', async () => {
  const erased: ExpectedStatement = {
    statement: 'from "story" where',
    values: [storyId],
    answer: storedRows([
      {
        ...storedRow(story, { title: ' ' }),
        erased_at: '2027-01-01 00:00:00+00',
      },
    ]),
  };
  const { result } = rename([erased, member('alice', [true, true, true])], {
    replaces: 'Untitled story',
  });
  assert.deepEqual(await result, { kind: 'not-available' });
});

test('STY-62 STY-79 a blank or too long title is invalid input, before any query', async () => {
  for (const title of ['  ', 'a'.repeat(201)]) {
    const { result, statements } = rename([], { title });
    assert.equal((await result).kind, 'invalid-input');
    assert.equal(statements.length, 0);
  }
});
