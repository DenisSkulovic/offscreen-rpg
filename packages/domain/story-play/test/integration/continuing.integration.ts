// Specification: continuing a story (SP-20 to SP-24): what choose loads, locks and writes. What a
// choice is, is decided in choose-option-rules.test.
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provision,
  submitting,
  type Harness,
  type Participant,
  type ScriptedStep,
} from '../fixtures/harness.js';
import { endStory } from '../fixtures/end-story.js';
import { snapshot } from '../fixtures/stored-data.js';
import { isRefusal, type Option, type Result } from '../fixtures/target.js';
import { startWithOpening } from '../fixtures/start-opening.js';

const ALLOWANCE = '50000000';

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

function lastAttempt(h: Harness): string {
  const id = h.started.at(-1);
  if (id === undefined) {
    assert.fail('no attempt was started');
  }
  return id;
}

/** Runs a command that must be refused and shows that no stored data changed. */
async function keepsNothing<T>(h: Harness, run: () => Promise<T>): Promise<T> {
  const before = await snapshot(h);
  const result = await run();
  assert.deepEqual(await snapshot(h), before);
  return result;
}

/** Ends a story at its latest passage, past the guard of its words: no submission can yet. */
async function endStory(h: Harness, storyId: string) {
  await h.exec(
    'alter table story_passage disable trigger story_passage_guard_words',
  );
  await h.exec(
    `update story_passage set options = '[]', ends = true
     where story_id = $1
       and "number" = (select max("number") from story_passage where story_id = $1)`,
    [storyId],
  );
  await h.exec(
    'alter table story_passage enable trigger story_passage_guard_words',
  );
}

async function choose(
  h: Harness,
  owner: Participant,
  storyId: string,
  passage: number,
  option: number,
) {
  return h.play.choose(owner, {
    storyId,
    passage,
    option,
  });
}

/** A scripted story at passage 1, whose opening step steps through `steps`. */
async function storyAtPassageOne(
  h: Harness,
  owner: Participant,
  steps: readonly ScriptedStep[],
  prompt = 'A lamp on a cliff.',
): Promise<string> {
  const started = admitted(
    await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      prompt,
    }),
  );
  const end = await h.runAttempt(lastAttempt(h), h.storyteller(steps));
  assert.deepEqual(end, { state: 'published', passage: 1 });
  return started.storyId;
}

function requestText(request: {
  system: string;
  messages: readonly { content: string }[];
}): string {
  return [request.system, ...request.messages.map((m) => m.content)].join('\n');
}

describe('continuing a story', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-24 the continuation keeps the chosen option as offered and the first input carries its label and risk', async () => {
    const owner = await h.participant();
    const offered: Option[] = [
      { label: 'Open the door', risk: 'The hinges are rotten' },
      { label: 'Wait for dawn' },
    ];
    const storyId = await storyAtPassageOne(
      h,
      owner,
      submitting({ options: offered }),
    );
    admitted(await choose(h, owner, storyId, 1, 0));
    const storyteller = h.storyteller(submitting({ text: 'The door opens.' }));
    await h.runAttempt(lastAttempt(h), storyteller);
    const first = storyteller.requests[0];
    assert.ok(first);
    const text = requestText(first);
    assert.ok(text.includes('Open the door'));
    assert.ok(text.includes('The hinges are rotten'));
    const passage = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.deepEqual(passage.options, offered);
    assert.equal(passage.chosen, 0);
  });

  it('SP-20 a published continuation becomes passage 2 and the choice is recorded on passage 1', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    admitted(await choose(h, owner, storyId, 1, 1));
    const end = await h.runAttempt(
      lastAttempt(h),
      h.storyteller(submitting({ text: 'The door opens.' })),
    );
    assert.deepEqual(end, { state: 'published', passage: 2 });
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).chosen,
      1,
    );
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 2)).text,
      'The door opens.',
    );
  });

  it('SP-21 SP-23 twenty concurrent mixed choices on one passage admit exactly one continuation', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const before = h.started.length;
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        h.play.choose(owner, { storyId, passage: 1, option: i % 2 }),
      ),
    );
    const successes = results.flatMap((r) => (isRefusal(r) ? [] : [r]));
    const fresh = successes.filter((r) => !r.replayed);
    assert.equal(fresh.length, 1);
    assert.equal(new Set(successes.map((r) => r.stepId)).size, 1);
    for (const result of results) {
      if (isRefusal(result)) {
        assert.equal(result.refused, 'already_chosen');
      }
    }
    assert.equal(h.started.length, before + 1);
  });

  it('SP-22 a repeated live choice returns the same step after the allowance is gone and the step cap rose', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
    });
    const { storyId } = await h.startedStory(owner, 1, 'live');
    const first = admitted(await choose(h, owner, storyId, 1, 0));
    await owner.setAllowance('0');
    const attempts = h.started.length;
    const cap = h.policy.continuation.live.cap;
    h.setCap('continuation', 'live', (BigInt(cap) * 2n).toString());
    try {
      const again = admitted(
        await h.play.choose(owner, {
          storyId,
          passage: 1,
          option: 0,
        }),
      );
      assert.equal(again.stepId, first.stepId);
      assert.equal(again.replayed, true);
    } finally {
      h.setCap('continuation', 'live', cap);
    }
    assert.equal(h.started.length, attempts);
  });

  it('SP-23 an option of a past passage is never executable except as the replay of the choice made', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 2);
    const past = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.notEqual(past.chosen, undefined);
    const attempts = h.started.length;
    for (let option = 0; option < past.options.length; option += 1) {
      if (option === past.chosen) {
        const replay = admitted(await choose(h, owner, storyId, 1, option));
        assert.equal(replay.replayed, true);
      } else {
        assert.deepEqual(
          await keepsNothing(h, () => choose(h, owner, storyId, 1, option)),
          { refused: 'out_of_date' },
        );
      }
    }
    assert.equal(h.started.length, attempts);
  });

  it('SP-436 an ended story starts no step, and the choice that led to its end gives its step', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 2);
    const past = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.ok(past.chosen !== undefined);
    await endStory(h, storyId);
    const attempts = h.started.length;

    const onward = await keepsNothing(h, () => choose(h, owner, storyId, 2, 0));
    const again = admitted(await choose(h, owner, storyId, 1, past.chosen));

    assert.deepEqual(onward, { refused: 'not_offered' });
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);
  });
});
