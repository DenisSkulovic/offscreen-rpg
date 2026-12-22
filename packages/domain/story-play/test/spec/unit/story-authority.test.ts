// Specification: who may read or play a story, and what a story's setting says (SP-33, SP-99,
// SP-120, SP-140). The membership row is scripted; what a write commits is proved elsewhere.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedAnswer,
} from '@offscreen/db/testing';
import { mayPlay, mayRead, storySetting } from '../../../src/commands/story.js';

const ID = '00000000-0000-4000-8000-000000000001';
const actor = { userId: ID };

/** What this check answers over a server that knows this membership. */
const asked = (check: typeof mayRead, membership: ScriptedAnswer) =>
  scriptedDatabase([
    { statement: 'from "story_member"', answer: membership },
  ]).db.transaction((tx) => check(tx, actor, ID));

const member = (canRead: boolean, canPlay: boolean) => [
  { id: ID, canAdmin: true, canRead, canPlay },
];

it('SP-33 SP-99 reading grants no playing, and neither is granted without a membership', async () => {
  for (const [membership, reads, plays] of [
    [[], false, false],
    [member(true, false), true, false],
    [member(false, true), false, false],
    [member(true, true), true, true],
  ] as const) {
    assert.equal(await asked(mayRead, membership), reads);
    assert.equal(await asked(mayPlay, membership), plays);
  }
});

it('SP-99 a failed membership read is an error, never the answer that the story is not there', async () => {
  for (const check of [mayRead, mayPlay]) {
    await assert.rejects(asked(check, new Error('connection lost')));
  }
});

it('SP-120 SP-140 a story is live or inspected only when its start wrote so', async () => {
  const setting = (rows: ScriptedAnswer) => {
    const expected: ExpectedStatement = {
      statement: 'from "story_setting"',
      answer: rows,
    };
    return storySetting(scriptedDatabase([expected]).db, ID);
  };
  assert.deepEqual(await setting([{ mode: 'live', inspect: false }]), {
    mode: 'live',
    inspect: false,
  });
  assert.deepEqual(await setting([{ mode: 'scripted', inspect: true }]), {
    mode: 'scripted',
    inspect: true,
  });
  assert.equal(await setting([]), undefined);
});
