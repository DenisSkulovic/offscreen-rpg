// Specification: a story erased by a process that has only the database ends as one erased by a
// host that writes (SP-492).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createAccountClosures } from '@offscreen/authn';
import { afterAll, beforeAll, it } from 'vitest';
import { createStoryErasure } from '../../src/worker/index.js';
import {
  call,
  provision,
  tools,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { quietLogger } from '../fixtures/illustration-config.js';
import { tablesContaining } from '../fixtures/stored-data.js';
import { isRefusal } from '../fixtures/target.js';

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

function lastAttempt(): string {
  const id = h.started.at(-1);
  assert.ok(id !== undefined, 'no attempt was started');
  return id;
}

/**
 * A published story with one more attempt, interrupted after its workspace was written, or only
 * admitted: both unfinished.
 */
async function unfinishedStory(owner: Participant, begun: boolean) {
  const { storyId } = await h.startedStory(owner, 1);
  const chosen = await h.play.choose(owner, {
    storyId,
    passage: 1,
    option: 0,
  });
  assert.ok(!isRefusal(chosen));
  const attemptId = lastAttempt();
  const scratch = `scratch${randomUUID().replaceAll('-', '')}`;
  if (begun) {
    const storyteller = h.storyteller([
      tools(call('write_file', { path: 'notes/a.md', content: scratch })),
      tools(call('write_file', { path: 'notes/b.md', content: scratch })),
    ]);
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'before_send',
      call: 2,
    });
    assert.equal(end.state, 'interrupted');
    assert.notDeepEqual(await tablesContaining(h, scratch), []);
  }
  return { storyId, attemptId, scratch };
}

/** What is left of the story: its attempts, their money, its passage and its words. */
async function left(
  owner: Participant,
  { storyId, attemptId, scratch }: Awaited<ReturnType<typeof unfinishedStory>>,
) {
  const attempts = await h.rows(
    `select state, failure_reason, cancel_requested_at is not null as cancelled
       from story_attempt where story_id = $1 order by state`,
    [storyId],
  );
  const story = await h.rows(
    `select title, (select count(*)::int from story_passage p
       where p.story_id = s.id and (title <> '' or options <> '[]')) as worded
       from story s where id = $1`,
    [storyId],
  );
  const operation = await h.operationOf(attemptId);
  const passage = await h.play.readPassage(owner, storyId, 1);
  assert.ok(!isRefusal(passage));
  return {
    attempts,
    story,
    operation: [operation?.state, operation?.charged],
    passage: [passage.content, passage.text],
    scratch: await tablesContaining(h, scratch),
  };
}

for (const [name, begun] of [
  ['an admitted', false],
  ['a begun', true],
] as const) {
  it(`SP-492 erases a story with ${name} attempt as a host that writes does, and tells nobody`, async () => {
    const owner = await h.participant();
    const writing = await unfinishedStory(owner, begun);
    await h.play.eraseStory(writing.storyId);
    const outside = await unfinishedStory(owner, begun);
    const notices = h.notices.length;
    const reports = h.attemptEnds.length;

    await createStoryErasure({
      db: h.db,
      logger: quietLogger,
      closures: createAccountClosures(h.db),
    }).erase(outside.storyId);

    assert.equal(h.notices.length, notices);
    assert.equal(h.attemptEnds.length, reports);
    const after = await left(owner, outside);
    assert.deepEqual(after, await left(owner, writing));
    assert.deepEqual(after.passage, ['erased', '']);
    assert.deepEqual(after.scratch, []);
  });
}
