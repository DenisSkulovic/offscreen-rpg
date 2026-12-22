// Specification: erasure of a story's content, SP-130 and SP-131 (VERIFICATION.md, Integration).
// Content is traced through a unique marker per text: after erasure no stored row holds it.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  call,
  provision,
  submitting,
  tools,
  type Harness,
  type Participant,
  type ScriptedStep,
} from '../harness.js';
import { isRefusal, type Result } from '../target.js';
import { tablesContaining } from './stored-data.js';

let h: Harness;
before(async () => {
  h = await provision();
});
after(async () => {
  await h.cleanup();
});

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

function lastAttempt(): string {
  const id = h.started.at(-1);
  assert.ok(id !== undefined, 'no attempt was started');
  return id;
}

function marker(name: string): string {
  return `${name}${randomUUID().replaceAll('-', '')}`;
}

/** A step writing the passage and an unpublished scratch note, then submitting. */
function writing(passage: string, scratch: string): ScriptedStep[] {
  return [
    tools(
      call('write_file', { path: 'passage.md', content: passage }),
      call('write_file', { path: 'notes/scratch.md', content: scratch }),
    ),
    tools(
      call('submit', {
        passage: { file: 'passage.md' },
        options: [{ label: 'Wait' }, { label: 'Go' }],
        publish: [],
        remove: [],
        atHand: [],
      }),
    ),
  ];
}

/** An opted-in story at passage 1, its text and scratch note carrying markers. */
async function inspectedStory(
  owner: Participant,
  passage: string,
  scratch: string,
) {
  const started = granted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: 'A garden behind a wall.',
      inspect: true,
    }),
  );
  const attemptId = lastAttempt();
  const end = await h.runAttempt(
    attemptId,
    h.storyteller(writing(passage, scratch)),
  );
  assert.deepEqual(end, { state: 'published', passage: 1 });
  return { storyId: started.storyId, openingAttemptId: attemptId };
}

async function chooseFirst(
  owner: Participant,
  storyId: string,
): Promise<string> {
  const maximum = await h.maximumFor(owner, storyId);
  granted(
    await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
  );
  return lastAttempt();
}

describe('erasing a story', () => {
  it('SP-130 leaves no passage, workspace revision, model input or output of the story, and keeps Usage records', async () => {
    const owner = await h.participant();
    const passageMarker = marker('passage');
    const scratchMarker = marker('scratch');
    const nextMarker = marker('next');
    const { storyId, openingAttemptId } = await inspectedStory(
      owner,
      passageMarker,
      scratchMarker,
    );
    const attemptId = await chooseFirst(owner, storyId);
    await h.runAttempt(
      attemptId,
      h.storyteller(writing(nextMarker, marker('scratchtwo'))),
    );

    const other = await h.participant();
    const neighbour = await h.startedStory(other, 2);
    const neighbourPassage = granted(
      await h.play.readPassage(other, neighbour.storyId, 2),
    );
    const operations = [
      await h.operationOf(openingAttemptId),
      await h.operationOf(attemptId),
    ];
    assert.ok(operations.every((o) => o !== null));

    // Before erasure the content is stored and inspectable.
    for (const content of [passageMarker, scratchMarker, nextMarker]) {
      assert.notDeepEqual(
        await tablesContaining(h, content),
        [],
        `${content} is not stored`,
      );
    }
    const inspection = h.inspection(owner);
    assert.ok(inspection !== null);
    assert.ok(
      JSON.stringify(await inspection.listSteps(owner, storyId)).includes(
        scratchMarker,
      ),
    );

    await h.play.eraseStory(storyId);

    for (const content of [passageMarker, scratchMarker, nextMarker]) {
      assert.deepEqual(
        await tablesContaining(h, content),
        [],
        `${content} is still stored`,
      );
    }
    assert.ok(
      !JSON.stringify(await inspection.listSteps(owner, storyId)).includes(
        scratchMarker,
      ),
    );
    for (const number of [1, 2]) {
      const passage = await h.play.readPassage(owner, storyId, number);
      assert.ok(
        !isRefusal(passage),
        `passage ${String(number)} is not reported`,
      );
      assert.equal(passage.content, 'erased');
      assert.equal(passage.text, '');
    }
    for (const read of [
      await h.play.readStory(owner, storyId),
      await h.play.listPassages(owner, storyId),
    ]) {
      const text = JSON.stringify(read);
      assert.ok(
        !text.includes(passageMarker) && !text.includes(nextMarker),
        'a read returned erased content',
      );
    }
    assert.deepEqual(
      [await h.operationOf(openingAttemptId), await h.operationOf(attemptId)],
      operations,
    );
    assert.deepEqual(
      await h.play.readPassage(other, neighbour.storyId, 2),
      neighbourPassage,
    );
  });

  it('SP-130 SP-131 marks and cancels an attempt in flight, keeps its financial record, and a later write of the same bytes revives nothing', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const scratchMarker = marker('inflight');
    const steps = writing(marker('inflightpassage'), scratchMarker);
    const first = h.storyteller(steps);
    const interrupted = await h.runAttempt(attemptId, first, {
      at: 'before_send',
      call: 2,
    });
    assert.equal(interrupted.state, 'interrupted');
    assert.notDeepEqual(await tablesContaining(h, scratchMarker), []);
    const operation = await h.operationOf(attemptId);
    assert.ok(operation !== null);

    await h.play.eraseStory(storyId);
    assert.deepEqual(await tablesContaining(h, scratchMarker), []);

    // The same execution tries to continue and write the same bytes again.
    const second = h.storyteller(steps);
    const end = await h.runAttempt(attemptId, second);
    assert.notEqual(end.state, 'published');
    assert.equal(
      second.requests.length,
      0,
      'a cancelled attempt sent a new model call',
    );
    assert.deepEqual(await tablesContaining(h, scratchMarker), []);
    const kept = await h.operationOf(attemptId);
    assert.ok(kept !== null);
    assert.equal(kept.cap, operation.cap);
  });

  it('SP-131 settles the expense of an erased attempt without depending on erased bytes', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const storyteller = h.storyteller(submitting({ text: marker('settled') }));
    const opened = await h.operationOf(attemptId);
    assert.ok(opened !== null);
    assert.equal(
      (
        await h.runAttempt(attemptId, storyteller, {
          at: 'after_send',
          call: 1,
        })
      ).state,
      'interrupted',
    );

    await h.play.eraseStory(storyId);
    await h.recover({ executionEnded: true });

    const operation = await h.operationOf(attemptId);
    assert.ok(operation !== null, 'the financial record was removed');
    assert.equal(operation.cap, opened.cap);
  });

  it('SP-204 a model result delivered after erasure is settled with no result text and reaches no passage, and the attempt fails cancelled', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const late = marker('late');
    const storyteller = h.storyteller(submitting({ text: late }));
    const previewed = h.previewed.length;

    // R1: erasure commits after the result arrived and before settlement begins.
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'after_answer',
      call: 1,
      run: () => h.play.eraseStory(storyId),
    });

    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.deepEqual(await tablesContaining(h, late), []);
    const calls = await h.rows<{
      state: string;
      result_text_id: string | null;
    }>(
      'SELECT state, result_text_id FROM model_call WHERE operation_id = (select operation_id from story_attempt where id = $1)',
      [attemptId],
    );
    assert.ok(calls.length > 0);
    assert.ok(
      calls.every((c) => c.state === 'settled' && c.result_text_id === null),
    );
    assert.notEqual((await h.operationOf(attemptId))?.state, 'open');
    assert.deepEqual(h.previewed.slice(previewed), []);
    assert.deepEqual(await h.play.readPassage(owner, storyId, 2), {
      refused: 'not_found',
    });
  });

  it('SP-204 work that meets an erased story without a cancellation request stores nothing readable and returns nothing', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const late = marker('late');
    const storyteller = h.storyteller(submitting({ text: late }));
    const previewed = h.previewed.length;

    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'after_answer',
      call: 1,
      run: () => h.eraseWithoutRequest(storyId),
    });

    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.deepEqual(await tablesContaining(h, late), []);
    const calls = await h.rows<{
      state: string;
      result_text_id: string | null;
      result_digest: string | null;
    }>(
      'SELECT state, result_text_id, result_digest FROM model_call WHERE operation_id = (select operation_id from story_attempt where id = $1)',
      [attemptId],
    );
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      state: 'settled',
      result_text_id: null,
      result_digest: null,
    });
    assert.notEqual((await h.operationOf(attemptId))?.state, 'open');
    assert.deepEqual(h.previewed.slice(previewed), []);
  });
});

describe('erasing a story with a held attempt', () => {
  it('SP-131 settles its open call and closes its operation', async () => {
    const owner = await h.participant();
    const { storyId } = granted(
      await h.play.start(owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        prompt: 'A lighthouse.',
        maximum: h.policy.opening.scripted.cap,
      }),
    );
    const attemptId = h.started.at(-1);
    assert.ok(attemptId !== undefined);
    const end = await h.runAttempt(
      attemptId,
      h.storyteller([{ kind: 'unknown_outcome' }]),
    );
    assert.equal(end.state, 'held');

    await h.play.eraseStory(storyId);

    assert.equal((await h.operationOf(attemptId))?.state, 'failed');
  });
});
