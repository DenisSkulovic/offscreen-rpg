// Specification: continuing a story (SP-20 to SP-24, SP-53 continuation input).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  call,
  MODEL_FAILURE,
  provision,
  submitting,
  tools,
  type Harness,
  type Participant,
  type ScriptedStep,
} from '../harness.js';
import { snapshot } from './stored-data.js';
import { isRefusal, type Option, type Result } from '../target.js';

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

/** A scripted story at passage 1, whose opening step steps through `steps`. */
async function storyAtPassageOne(
  h: Harness,
  owner: Participant,
  steps: readonly ScriptedStep[],
  prompt = 'A lamp on a cliff.',
): Promise<string> {
  const started = admitted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      source: { kind: 'prompt', prompt },
    }),
  );
  const end = await h.runAttempt(lastAttempt(h), h.storyteller(steps));
  assert.deepEqual(end, { state: 'published', passage: 1 });
  return started.storyId;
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
    maximum: await h.maximumFor(owner, storyId),
  });
}

function requestText(request: {
  system: string;
  messages: readonly { content: string }[];
}): string {
  return [request.system, ...request.messages.map((m) => m.content)].join('\n');
}

describe('continuing a story', () => {
  let h: Harness;
  before(async () => {
    h = await provision();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-20 a participant with play capability continues by choosing an option of the current passage', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const before = h.started.length;
    const chosen = admitted(await choose(h, owner, storyId, 1, 0));
    assert.equal(chosen.replayed, false);
    assert.equal(typeof chosen.stepId, 'string');
    assert.equal(h.started.length, before + 1);
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(view.passage?.number, 1);
    assert.equal(view.continuation?.state, 'writing');
    assert.equal((await h.operationOf(lastAttempt(h)))?.state, 'open');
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

  it('SP-21 once a continuation is admitted a different option is already_chosen and nothing changes', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    admitted(await choose(h, owner, storyId, 1, 0));
    const attempts = h.started.length;
    assert.deepEqual(
      await keepsNothing(h, () => choose(h, owner, storyId, 1, 1)),
      { refused: 'already_chosen' },
    );
    assert.equal(h.started.length, attempts);
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).chosen,
      0,
    );
  });

  it('SP-21 SP-23 SP-170 twenty concurrent mixed choices on one passage admit exactly one continuation', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const before = h.started.length;
    const maximum = await h.maximumFor(owner, storyId);
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        h.play.choose(owner, { storyId, passage: 1, option: i % 2, maximum }),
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

  it('SP-22 repeating a choice returns the same step, also after the step has failed', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const first = admitted(await choose(h, owner, storyId, 1, 0));
    const attemptId = lastAttempt(h);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const attempts = h.started.length;
    const again = admitted(await choose(h, owner, storyId, 1, 0));
    assert.equal(again.stepId, first.stepId);
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);
  });

  it('SP-22 a repeated live choice returns the same step after the daily steps are used up, the feature is revoked and the allowance is gone', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: true,
      dailySteps: 5,
    });
    const { storyId } = await h.startedStory(owner, 1, 'live');
    const first = admitted(await choose(h, owner, storyId, 1, 0));
    await owner.useUpDailySteps();
    await owner.setLiveWriting(false);
    await owner.setAllowance('0');
    const attempts = h.started.length;
    const again = admitted(
      await h.play.choose(owner, {
        storyId,
        passage: 1,
        option: 0,
        maximum: h.policy.continuation.live.cap,
      }),
    );
    assert.equal(again.stepId, first.stepId);
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);
  });

  it('SP-22 a repeated choice returns the same step after the story has moved to the next passage', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const first = admitted(await choose(h, owner, storyId, 1, 0));
    const end = await h.runAttempt(
      lastAttempt(h),
      h.storyteller(submitting({})),
    );
    assert.deepEqual(end, { state: 'published', passage: 2 });
    const attempts = h.started.length;
    const again = admitted(await choose(h, owner, storyId, 1, 0));
    assert.equal(again.stepId, first.stepId);
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);
  });

  it('SP-22 a repeated choice returns the same step after the step maximum rose', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const first = admitted(await choose(h, owner, storyId, 1, 0));
    const cap = h.policy.continuation.scripted.cap;
    h.setCap('continuation', 'scripted', (BigInt(cap) * 2n).toString());
    try {
      const again = admitted(
        await h.play.choose(owner, {
          storyId,
          passage: 1,
          option: 0,
          maximum: cap,
        }),
      );
      assert.equal(again.stepId, first.stepId);
      assert.equal(again.replayed, true);
    } finally {
      h.setCap('continuation', 'scripted', cap);
    }
  });

  it('SP-23 a command naming a passage other than the current one is out_of_date and nothing changes', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 2);
    assert.deepEqual(
      await keepsNothing(h, () => choose(h, owner, storyId, 3, 0)),
      { refused: 'out_of_date' },
    );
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

  it('SP-23 an option the passage did not offer is not_offered and nothing changes', async () => {
    const owner = await h.participant();
    const storyId = await storyAtPassageOne(
      h,
      owner,
      submitting({
        options: [{ label: 'One' }, { label: 'Two' }, { label: 'Three' }],
      }),
    );
    assert.deepEqual(
      await keepsNothing(h, () => choose(h, owner, storyId, 1, 5)),
      { refused: 'not_offered' },
    );
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).chosen,
      undefined,
    );
  });

  it('SP-23 the checks run in order: out_of_date before not_offered, and not_offered before already_chosen', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 2);
    assert.deepEqual(await choose(h, owner, storyId, 1, 9), {
      refused: 'out_of_date',
    });

    const current = await h.startedStory(owner, 1);
    admitted(await choose(h, owner, current.storyId, 1, 0));
    assert.deepEqual(await choose(h, owner, current.storyId, 1, 9), {
      refused: 'not_offered',
    });
    assert.deepEqual(await choose(h, owner, current.storyId, 1, 1), {
      refused: 'already_chosen',
    });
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

  it('SP-53 the continuation input holds the latest passage, the chosen option and the documents at hand, and no other Library document', async () => {
    const owner = await h.participant();
    const storyId = await storyAtPassageOne(h, owner, [
      tools(
        call('workspace_write', {
          path: 'passage.md',
          text: 'The harbour wakes under fog.',
        }),
        call('workspace_write', {
          path: 'hand.md',
          text: 'HAND-DOCUMENT-TEXT',
        }),
        call('workspace_write', {
          path: 'other.md',
          text: 'OTHER-DOCUMENT-TEXT',
        }),
      ),
      tools(
        call('submit', {
          passage: { file: 'passage.md' },
          options: [{ label: 'Row out' }, { label: 'Stay ashore' }],
          publish: [
            { file: 'hand.md', path: 'hand.md', spoiler: false },
            { file: 'other.md', path: 'other.md', spoiler: false },
          ],
          remove: [],
          atHand: ['hand.md'],
        }),
      ),
    ]);
    admitted(await choose(h, owner, storyId, 1, 0));
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(lastAttempt(h), storyteller);
    const first = storyteller.requests[0];
    assert.ok(first);
    const text = requestText(first);
    assert.ok(text.includes('The harbour wakes under fog.'));
    assert.ok(text.includes('Row out'));
    assert.ok(text.includes('hand.md'));
    assert.equal(text.includes('OTHER-DOCUMENT-TEXT'), false);
    assert.equal(text.includes('other.md'), false);
  });
});
