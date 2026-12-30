// Specification: erasure of a story's content, SP-130 and SP-131 (VERIFICATION.md, Integration).
// Content is traced through a unique marker per text: after erasure no stored row holds it.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, it } from 'vitest';
import * as storyPlayTables from '../../src/db/tables/index.js';
import {
  call,
  MODEL_FAILURE,
  provision,
  submitting,
  tools,
  type Harness,
  type Participant,
  type ScriptedStep,
} from '../fixtures/harness.js';
import { partsOf } from '../fixtures/parts.js';
import { holdStory } from '../fixtures/story-lock.js';
import { isRefusal, type Result } from '../fixtures/target.js';
import { tablesContaining } from '../fixtures/stored-data.js';
import { startWithOpening } from '../fixtures/start-opening.js';

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

/**
 * Every table Story Play declares, so that a new table or column is searched without being named
 * here, and Agents' turns of the story. What Stories and the Library keep is theirs to erase
 * (STY-49, DC-66).
 */
const OWN_TABLES: ReadonlySet<string> = new Set(
  [
    ...Object.values(storyPlayTables).flatMap((table) =>
      is(table, PgTable) ? [getTableName(table)] : [],
    ),
    'agent_tool_call',
    'agent_turn',
  ].map((table) => `public.${table}`),
);

/**
 * Every column of those tables that could hold words. An erasure empties the first kind; the
 * second holds only codes, ids, digests and names of ours. A new column fails the case until it
 * is classified here.
 */
const TEXT_COLUMNS = {
  emptied: [
    'story_attempt.proposal',
    'story_passage.at_hand',
    'story_passage.options',
    'story_passage.scene',
    'story_passage.title',
    'story_setup.at_hand',
    'story_step.capture',
    'story_workspace_revision.path',
  ],
  wordless: [
    'agent_tool_call.effect_key',
    'agent_tool_call.input_digest',
    'agent_tool_call.state',
    'agent_tool_call.tool',
    'story_attempt.actor_id',
    'story_attempt.execution_ref',
    'story_attempt.failure_reason',
    'story_attempt.state',
    'story_choice.actor_id',
    'story_illustration.actor_id',
    'story_illustration.failure',
    'story_illustration.state',
    'story_inspection_audit.developer_id',
    'story_inspection_audit.subject',
    'story_setting.mode',
    'story_step.kind',
    'story_workspace_revision.tool_call_key',
  ],
};

async function listTextColumns(): Promise<string[]> {
  const rows = await h.rows<{ column: string }>(
    `select table_name || '.' || column_name as column from information_schema.columns
      where table_schema = 'public' and table_name = any($1)
        and data_type in ('text', 'character varying', 'character', 'json', 'jsonb', 'ARRAY', 'bytea')`,
    [[...OWN_TABLES].map((table) => table.slice('public.'.length))],
  );
  return rows.map((row) => row.column).sort();
}

/** Which planted words a row of Story Play holds, as `kind in table`. */
async function findWords(
  words: Readonly<Record<string, string>>,
): Promise<string[]> {
  const found: string[] = [];
  for (const [kind, word] of Object.entries(words)) {
    const tables = await tablesContaining(h, word);
    found.push(
      ...tables
        .filter((table) => OWN_TABLES.has(table))
        .map((table) => `${kind} in ${table}`),
    );
  }
  return found;
}

/** How many files and revisions the workspaces of a story hold. */
async function countWorkspace(storyId: string) {
  return await h.rows(
    `select count(distinct (step_id, path))::int as files, count(*)::int as revisions
       from story_workspace_revision where story_id = $1`,
    [storyId],
  );
}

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

function proposalSaying(text: string) {
  return {
    passage: { text },
    options: [{ label: 'Wait' }, { label: 'Go' }],
    publish: [],
    remove: [],
    atHand: [],
  };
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
    await startWithOpening(h, owner, {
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

  it('SP-318 knows of every column that could hold words whether an erasure empties it', async () => {
    assert.deepEqual(
      await listTextColumns(),
      [...TEXT_COLUMNS.emptied, ...TEXT_COLUMNS.wordless].sort(),
    );
  });

  it('SP-318 leaves no title, option, path, name of a reference or proposal of the story in a row of Story Play', async () => {
    const owner = await h.participant();
    const words = {
      title: marker('title'),
      option: marker('option'),
      risk: marker('risk'),
      passage: marker('inline'),
      path: marker('path'),
      atHand: marker('athand'),
      reference: marker('alias'),
    };
    const reference = await h.referenceLibrary(owner, words.reference);
    await reference.publish('world/old.md', 'Old lore.');
    const { storyId } = granted(
      await startWithOpening(h, owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
        prompt: 'A garden behind a wall.',
        references: [reference.libraryId],
        inspect: true,
      }),
    );
    const scratch = `notes/${words.path}.md`;
    const kept = `notes/${words.atHand}.md`;
    const storyteller = h.storyteller([
      tools(
        call('write_file', { path: scratch, content: 'A bell.' }),
        call('write_file', { path: kept, content: 'A gate.' }),
      ),
      tools(call('write_file', { path: scratch, content: 'Two bells.' })),
      ...submitting({
        passage: { text: words.passage },
        title: words.title,
        options: [{ label: words.option, risk: words.risk }, { label: 'Go' }],
        publish: [{ file: kept, path: kept }],
        atHand: [kept],
      }),
    ]);
    assert.deepEqual(await h.runAttempt(lastAttempt(), storyteller), {
      state: 'published',
      passage: 1,
    });
    const planted = await findWords(words);
    for (const kind of Object.keys(words)) {
      assert.ok(
        planted.some((found) => found.startsWith(`${kind} in `)),
        `no row holds the ${kind} before the erasure`,
      );
    }
    const workspace = await countWorkspace(storyId);

    await h.play.eraseStory(storyId);

    assert.deepEqual(await findWords(words), []);
    // The records stay, each file's revisions still one file (SP-163, SP-322).
    assert.deepEqual(await countWorkspace(storyId), workspace);
    const passage = granted(await h.play.readPassage(owner, storyId, 1));
    assert.deepEqual([passage.title, passage.options], [undefined, []]);
    const inspection = h.inspection(owner);
    assert.ok(inspection !== null);
    const reads = JSON.stringify([
      granted(await h.play.readStory(owner, storyId)),
      granted(await h.play.listPassages(owner, storyId)),
      granted(await inspection.listSteps(owner, storyId)),
    ]);
    for (const word of Object.values(words)) {
      assert.ok(!reads.includes(word), `a read still says ${word}`);
    }
  });

  it('SP-204 SP-318 an attempt that nobody asked to cancel seals no proposal in an erased story', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const late = marker('sealed');
    const storyteller = h.storyteller(submitting({ text: late }));
    await h.runAttempt(attemptId, storyteller, { at: 'before_send', call: 2 });
    await h.eraseWithoutRequest(storyId);
    const { attempts } = partsOf(h.internals.config);

    const sealed = await attempts.seal(attemptId, proposalSaying(late));

    assert.equal(sealed, false);
    assert.deepEqual(await tablesContaining(h, late), []);
  });

  /**
   * A seal and an erasure of one running attempt, each on a connection of its own, queued on the
   * story's lock in this order.
   */
  async function sealAndErase(first: 'seal' | 'erasure') {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const attemptId = await chooseFirst(owner, storyId);
    const late = marker('raced');
    const storyteller = h.storyteller(submitting({ text: late }));
    await h.runAttempt(attemptId, storyteller, { at: 'before_send', call: 2 });
    const { attempts } = partsOf(h.internals.config);
    const seal = () => attempts.seal(attemptId, proposalSaying(late));
    const erase = () => h.play.eraseStory(storyId);
    const held = await holdStory(h, storyId);
    let sealed: Promise<boolean> | undefined;
    let erased: Promise<void> | undefined;
    try {
      if (first === 'seal') {
        sealed = seal();
        await h.waitUntilBlocked(1);
        erased = erase();
      } else {
        erased = erase();
        await h.waitUntilBlocked(1);
        sealed = seal();
      }
      await h.waitUntilBlocked(2);
    } finally {
      await held.finish();
    }
    const [answer] = await Promise.all([sealed, erased]);
    const rows = await h.rows(
      'select proposal from story_attempt where id = $1',
      [attemptId],
    );
    return { sealed: answer, rows, left: await tablesContaining(h, late) };
  }

  it('SP-204 SP-318 a seal that waits behind the erasure stores nothing', async () => {
    assert.deepEqual(await sealAndErase('erasure'), {
      sealed: false,
      rows: [{ proposal: null }],
      left: [],
    });
  });

  it('SP-204 SP-318 a proposal sealed just before the erasure is emptied by it', async () => {
    assert.deepEqual(await sealAndErase('seal'), {
      sealed: true,
      rows: [{ proposal: {} }],
      left: [],
    });
  });

  it('SP-64 SP-319 a retry in an erased story sends nothing and fails as cancelled', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const failed = await chooseFirst(owner, storyId);
    await h.runAttempt(failed, h.storyteller([MODEL_FAILURE]));
    await h.play.eraseStory(storyId);
    const maximum = await h.maximumFor(owner, storyId);
    granted(await h.play.retry(owner, { storyId, attemptId: failed, maximum }));
    const storyteller = h.storyteller(submitting({ text: marker('retried') }));

    const end = await h.runAttempt(lastAttempt(), storyteller);

    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.equal(storyteller.requests.length, 0);
  });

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
    }>(
      'SELECT state, result_text_id FROM model_call WHERE operation_id = (select operation_id from story_attempt where id = $1)',
      [attemptId],
    );
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      state: 'settled',
      result_text_id: null,
    });
    assert.notEqual((await h.operationOf(attemptId))?.state, 'open');
    assert.deepEqual(h.previewed.slice(previewed), []);
  });
});
