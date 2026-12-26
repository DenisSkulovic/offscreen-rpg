// Specification: erasure of a story's content, SP-130 and SP-131 (VERIFICATION.md, Integration).
// Content is traced through a unique marker per text: after erasure no stored row holds it.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  call,
  provision,
  submitting,
  tools,
  type Harness,
  type Participant,
  type ScriptedStep,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';
import { tablesContaining } from '../fixtures/stored-data.js';

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

/** The tables of Story Play; what Stories and the Library keep is theirs to erase (STY-49, DC-66). */
const OWN_TABLES: ReadonlySet<string> = new Set(
  [
    'story_attempt',
    'story_choice',
    'story_document_class',
    'story_illustration',
    'story_inspection_audit',
    'story_passage',
    'story_setting',
    'story_step',
    'story_tool_call',
    'story_workspace_revision',
  ].map((table) => `public.${table}`),
);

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
  return { storyId: started.storyId };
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
  it('SP-130 leaves no passage or workspace revision, model input or output of the story in any table', async () => {
    const owner = await h.participant();
    const [passage, scratch] = [marker('passage'), marker('scratch')];
    const { storyId } = await inspectedStory(owner, passage, scratch);
    for (const content of [passage, scratch]) {
      assert.notDeepEqual(await tablesContaining(h, content), []);
    }

    await h.play.eraseStory(storyId);

    for (const content of [passage, scratch]) {
      assert.deepEqual(await tablesContaining(h, content), []);
    }
  });

  it.fails(
    'SP-318 leaves no title, option, path, name of a reference or proposal of the story in a row of Story Play',
    async () => {
      const owner = await h.participant();
      const words = {
        title: marker('title'),
        option: marker('option'),
        passage: marker('inline'),
        path: marker('path'),
        atHand: marker('athand'),
        reference: marker('alias'),
      };
      const reference = await h.referenceLibrary(owner, words.reference);
      await reference.publish('world/old.md', 'Old lore.');
      const { storyId } = granted(
        await h.play.start(owner, {
          clientKey: randomUUID(),
          mode: 'scripted',
          maximum: h.policy.opening.scripted.cap,
          prompt: 'A garden behind a wall.',
          references: [reference.libraryId],
        }),
      );
      const kept = `notes/${words.atHand}.md`;
      const storyteller = h.storyteller([
        tools(
          call('write_file', {
            path: `notes/${words.path}.md`,
            content: 'A bell.',
          }),
          call('write_file', { path: kept, content: 'A gate.' }),
        ),
        ...submitting({
          passage: { text: words.passage },
          title: words.title,
          options: [{ label: words.option }, { label: 'Go' }],
          publish: [{ file: kept, path: kept }],
          atHand: [kept],
        }),
      ]);
      assert.deepEqual(await h.runAttempt(lastAttempt(), storyteller), {
        state: 'published',
        passage: 1,
      });

      await h.play.eraseStory(storyId);

      const left: string[] = [];
      for (const [kind, word] of Object.entries(words)) {
        const tables = await tablesContaining(h, word);
        left.push(
          ...tables
            .filter((table) => OWN_TABLES.has(table))
            .map((table) => `${kind} in ${table}`),
        );
      }
      assert.deepEqual(left, []);
    },
  );

  it.todo(
    'SP-334 a text or image removed by law or for safety is gone from every story, and the story says so',
  );

  it('SP-130 every read of an erased story, inspection too, says erased and substitutes nothing', async () => {
    const owner = await h.participant();
    const [text, scratch] = [marker('passage'), marker('scratch')];
    const { storyId } = await inspectedStory(owner, text, scratch);
    const inspection = h.inspection(owner);
    assert.ok(inspection !== null);
    const inspected = async () =>
      JSON.stringify(granted(await inspection.listSteps(owner, storyId)));
    assert.ok((await inspected()).includes(scratch));

    await h.play.eraseStory(storyId);

    const passage = granted(await h.play.readPassage(owner, storyId, 1));
    assert.deepEqual([passage.content, passage.text], ['erased', '']);
    const reads = JSON.stringify([
      granted(await h.play.readStory(owner, storyId)),
      granted(await h.play.listPassages(owner, storyId)),
      await inspected(),
    ]);
    assert.ok(!reads.includes(text) && !reads.includes(scratch));
  });

  it('SP-322 keeps the Usage record of the story and the content of another', async () => {
    const [owner, other] = [await h.participant(), await h.participant()];
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = lastAttempt();
    const neighbour = await h.startedStory(other, 1);
    const kept = async () => [
      await h.operationOf(attemptId),
      granted(await h.play.readPassage(other, neighbour.storyId, 1)),
    ];
    const before = await kept();
    assert.ok(before[0] !== null);

    await h.play.eraseStory(storyId);

    assert.deepEqual(await kept(), before);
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

  it('SP-131 SP-322 a call sent before the erasure is settled at its reservation once its execution ended', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const storyteller = h.storyteller(submitting({ text: marker('settled') }));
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
    assert.deepEqual(
      [operation?.state, operation?.charged],
      ['failed', '100000'],
    );
  });

  it('SP-319 a model result delivered after erasure is settled with no result text and reaches no passage, and the attempt fails cancelled', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const late = marker('late');
    const storyteller = h.storyteller(submitting({ text: late }));
    let previewed = 0;

    // R1: erasure commits after the result arrived and before settlement begins.
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'after_answer',
      call: 1,
      run: async () => {
        await h.play.eraseStory(storyId);
        previewed = h.previewed.length;
      },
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
    let previewed = 0;

    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'after_answer',
      call: 1,
      run: async () => {
        await h.eraseWithoutRequest(storyId);
        previewed = h.previewed.length;
      },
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
