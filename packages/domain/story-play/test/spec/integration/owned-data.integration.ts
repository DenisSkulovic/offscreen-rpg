// Specification: the data Story Play owns, SP-160 to SP-165, and its serialization with
// Stories and Usage, SP-176 (VERIFICATION.md, Integration).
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
import { isRefusal, type LibraryEntry, type Result } from '../target.js';
import { sql } from 'drizzle-orm';
import { tablesContaining } from './stored-data.js';

let h: Harness;
before(async () => {
  h = await provision();
});
after(async () => {
  await h.cleanup();
});

const DAY = 24 * 60 * 60 * 1000;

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

async function beginStory(owner: Participant, inspect = false) {
  const started = granted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      source: { kind: 'prompt', prompt: 'A river that runs uphill.' },
      ...(inspect ? { inspect: true as const } : {}),
    }),
  );
  return { storyId: started.storyId, attemptId: lastAttempt() };
}

async function choose(
  actor: Participant,
  storyId: string,
  passage: number,
  option = 0,
): Promise<string> {
  const maximum = await h.maximumFor(actor, storyId);
  granted(await h.play.choose(actor, { storyId, passage, option, maximum }));
  return lastAttempt();
}

async function advance(
  owner: Participant,
  storyId: string,
  passage: number,
  steps: readonly ScriptedStep[] = submitting({
    text: `Passage ${String(passage + 1)}.`,
  }),
) {
  const attemptId = await choose(owner, storyId, passage);
  assert.deepEqual(await h.runAttempt(attemptId, h.storyteller(steps)), {
    state: 'published',
    passage: passage + 1,
  });
}

/** A step publishing one ordinary document with its passage. */
function publishing(
  text: string,
  path: string,
  document: string,
): ScriptedStep[] {
  return [
    tools(
      call('write_file', { path: 'passage.md', content: text }),
      call('write_file', { path: 'draft.md', content: document }),
    ),
    tools(
      call('submit', {
        passage: { file: 'passage.md' },
        options: [{ label: 'Wait' }, { label: 'Go' }],
        publish: [{ file: 'draft.md', path, spoiler: false }],
        remove: [],
        atHand: [path],
      }),
    ),
  ];
}

async function libraryAt(
  actor: Participant,
  storyId: string,
  number: number,
): Promise<LibraryEntry[]> {
  const entries: LibraryEntry[] = [];
  let cursor: string | undefined;
  do {
    const page = granted(
      await h.play.readLibrary(actor, {
        storyId,
        passage: number,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    );
    entries.push(...page.items);
    cursor = page.next;
  } while (cursor !== undefined);
  return entries;
}

describe('identity of the stored records', () => {
  it('SP-160 identifies a passage by story and number, a step by story and base, an attempt by step and ordinal', async () => {
    const owner = await h.participant();
    const first = await h.startedStory(owner, 2);
    const second = await h.startedStory(owner, 2);
    assert.notEqual(
      granted(await h.play.readPassage(owner, first.storyId, 1)).text,
      granted(await h.play.readPassage(owner, second.storyId, 1)).text,
      'two stories share passage 1',
    );

    const { storyId, attemptId } = await beginStory(owner, true);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const view = granted(await h.play.readStory(owner, storyId));
    assert.ok(view.continuation?.state === 'failed');
    const retried = granted(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: view.continuation.retry.maximum,
      }),
    );
    await h.runAttempt(retried.attemptId, h.storyteller(submitting({})));
    await advance(owner, storyId, 1);

    const inspection = h.inspection(owner);
    assert.ok(inspection !== null);
    const steps = granted(await inspection.listSteps(owner, storyId));
    assert.equal(
      steps.length,
      2,
      'one step for the opening and one for the base of passage 1',
    );
    assert.deepEqual(
      steps[0]?.attempts.map((a) => a.attemptId),
      [attemptId, retried.attemptId],
    );
    assert.equal(steps[1]?.attempts.length, 1);
  });

  it('SP-160 SP-161 never changes a published passage, its options or its choice, even when another option is chosen later', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 2);
    const before = granted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(before.chosen, 0);

    await advance(owner, storyId, 2);
    await advance(owner, storyId, 3);

    // Another option of a past passage is refused and changes nothing.
    const again = await h.play.choose(owner, {
      storyId,
      passage: 1,
      option: 1,
      maximum: await h.maximumFor(owner, storyId),
    });
    assert.ok(isRefusal(again));
    assert.ok(
      ['out_of_date', 'already_chosen'].includes(again.refused),
      again.refused,
    );

    assert.deepEqual(
      granted(await h.play.readPassage(owner, storyId, 1)),
      before,
    );
  });
});

describe('the state at every passage', () => {
  it('SP-162 keeps each passage and the Library as of it readable after 30 more passages and a long time', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    await advance(
      owner,
      storyId,
      1,
      publishing('Two.', 'notes/map.md', 'The map.'),
    );
    await advance(owner, storyId, 2);

    const passages = [];
    const libraries = [];
    for (const number of [1, 2, 3]) {
      passages.push(granted(await h.play.readPassage(owner, storyId, number)));
      libraries.push(await libraryAt(owner, storyId, number));
    }
    assert.ok(libraries[1]?.some((e) => e.path === 'notes/map.md'));
    // The document at hand after passage 2 and the settings it was written under are kept.
    assert.equal(
      libraries[1]?.find((e) => e.path === 'notes/map.md')?.atHand,
      true,
    );
    assert.equal(
      libraries[0]?.some((e) => e.atHand),
      false,
    );

    for (let passage = 3; passage < 33; passage += 1) {
      await advance(owner, storyId, passage);
    }
    h.clock.advance(400 * DAY);
    await h.recover({ executionEnded: true });

    for (const [index, number] of [1, 2, 3].entries()) {
      assert.deepEqual(
        granted(await h.play.readPassage(owner, storyId, number)),
        { ...passages[index], chosen: 0 },
        `passage ${String(number)} changed`,
      );
      assert.deepEqual(
        await libraryAt(owner, storyId, number),
        libraries[index],
        `Library at ${String(number)}`,
      );
    }
  });
});

describe('the records of a step', () => {
  it('SP-163 keeps a step’s model records and workspace for the story’s lifetime, though nobody inspects them', async () => {
    const owner = await h.participant();
    const note = `note${randomUUID().replaceAll('-', '')}`;
    const { storyId, attemptId } = await beginStory(owner);
    const steps = [
      tools(call('write_file', { path: 'notes/scratch.md', content: note })),
      ...submitting({ text: 'One.' }),
    ];
    assert.deepEqual(await h.runAttempt(attemptId, h.storyteller(steps)), {
      state: 'published',
      passage: 1,
    });
    assert.notDeepEqual(await tablesContaining(h, note), []);

    for (let passage = 1; passage < 4; passage += 1) {
      await advance(owner, storyId, passage);
    }
    h.clock.advance(400 * DAY);
    await h.recover({ executionEnded: true });

    assert.notDeepEqual(
      await tablesContaining(h, note),
      [],
      'the workspace record was removed',
    );
  });
});

describe('reading what is not there', () => {
  it('SP-164 answers a passage that does not exist as not found, never as an empty passage', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 2);
    assert.deepEqual(await h.play.readPassage(owner, storyId, 3), {
      refused: 'not_found',
    });
    assert.deepEqual(await h.play.readPassage(owner, storyId, 99), {
      refused: 'not_found',
    });
  });

  it('SP-164 reports erased and corrupt content as such, distinct from missing and from present', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 3);
    const erased = await h.startedStory(owner, 1);
    await h.corrupt(storyId, 2);
    await h.play.eraseStory(erased.storyId);

    const present = granted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(present.content, 'present');
    assert.notEqual(present.text, '');
    const corrupt = granted(await h.play.readPassage(owner, storyId, 2));
    assert.equal(corrupt.content, 'corrupt');
    assert.equal(corrupt.text, '');
    assert.equal(
      granted(await h.play.readPassage(owner, storyId, 3)).content,
      'present',
    );
    const gone = await h.play.readPassage(owner, erased.storyId, 1);
    assert.ok(!isRefusal(gone));
    assert.equal(gone.content, 'erased');
    assert.equal(gone.text, '');
    assert.deepEqual(await h.play.readPassage(owner, storyId, 4), {
      refused: 'not_found',
    });
  });
  it(
    'SP-160 stored rows obey the identity and uniqueness rules, and SP-165 each access path is served by an index (needs construction: the table and index names of src/db, to query pg_indexes and EXPLAIN)',
    { todo: true },
  );
});

describe('serialization with Stories and Usage', () => {
  it(
    'SP-176 a command racing a membership removal ends one way: refused, or admitted and then fenced at publication',
    {
      timeout: 120_000,
    },
    async () => {
      for (let round = 0; round < 6; round += 1) {
        const owner = await h.participant();
        const { storyId } = await h.startedStory(owner, 1);
        const member = await h.addMember(storyId, owner, ['read', 'play']);
        const maximum = await h.maximumFor(member, storyId);

        const [answer] = await Promise.all([
          h.play.choose(member, { storyId, passage: 1, option: 0, maximum }),
          h.removeMember(storyId, owner, member),
        ]);

        if (isRefusal(answer)) {
          assert.deepEqual(answer, { refused: 'not_found' });
        } else {
          const end = await h.runAttempt(
            lastAttempt(),
            h.storyteller(submitting({})),
          );
          // Revocation cancels the run (SP-64); one revoked after its last check is fenced at publication.
          assert.ok(
            end.state === 'fenced' ||
              (end.state === 'failed' && end.reason === 'cancelled'),
            JSON.stringify(end),
          );
        }
        assert.deepEqual(await h.play.readStory(member, storyId), {
          refused: 'not_found',
        });
      }
    },
  );

  it(
    'SP-176 concurrent commands of one payer on different stories all complete and are admitted',
    {
      timeout: 120_000,
    },
    async () => {
      const owner = await h.participant();
      const stories = [];
      for (let story = 0; story < 6; story += 1) {
        stories.push(await h.startedStory(owner, 1));
      }
      const maximum = h.policy.continuation.scripted.cap;

      const answers = await Promise.all(
        stories.map(({ storyId }) =>
          h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
        ),
      );

      for (const answer of answers) {
        assert.ok(!isRefusal(answer));
      }
      assert.equal(
        new Set(answers.map((a) => (isRefusal(a) ? '' : a.stepId))).size,
        stories.length,
      );
    },
  );
});

/** A story's first step, attempt and passage text, read from its stored records. */
async function recordsOf(storyId: string) {
  const [row] = await h.rows<{
    step_id: string;
    attempt_id: string;
    text_id: string;
  }>(
    `SELECT a.step_id, a.id AS attempt_id, p.text_id
       FROM story_attempt a JOIN story_step s ON s.id = a.step_id
       JOIN story_passage p ON p.story_id = s.story_id
      WHERE s.story_id = $1 ORDER BY p.number LIMIT 1`,
    [storyId],
  );
  assert.ok(row, 'the story has records');
  return row;
}

/**
 * Copies one stored row of `table` matching `where` (built from stored ids only), with `patch` applied, as the runtime role
 * would insert it; the insert must be refused by a foreign key that includes the story.
 */
async function refusedAcrossStories(
  table: string,
  where: string,
  patch: Record<string, unknown>,
  constraint = /story_id/,
): Promise<void> {
  const [row] = await h.rows<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${table} WHERE ${where}`,
  );
  assert.ok(row && row.n > 0, `no ${table} row to copy`);
  await assert.rejects(
    h.db.execute(
      sql.raw(
        `INSERT INTO ${table} SELECT (jsonb_populate_record(NULL::${table}, to_jsonb(t) || '${JSON.stringify(patch)}'::jsonb)).* FROM ${table} t WHERE ${where} LIMIT 1`,
      ),
    ),
    (error: unknown) => {
      const cause: unknown = Reflect.get(Object(error), 'cause') ?? error;
      assert.equal(Reflect.get(Object(cause), 'code'), '23503', String(error));
      assert.match(
        String(Reflect.get(Object(cause), 'constraint')),
        constraint,
      );
      return true;
    },
  );
}

describe('scope integrity of the stored records', () => {
  it('SP-205 a tool call or workspace revision naming an attempt or step of another story, and an attempt keyed outside its step, are refused by the database', async () => {
    // An attempt cannot be copied (its Usage operation is unique), so the key is read from the catalogue.
    const keys = await h.rows<{ definition: string }>(
      `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
        WHERE conrelid = 'story_attempt'::regclass AND contype = 'f'`,
    );
    assert.ok(
      keys.some((k) =>
        k.definition.includes(
          'FOREIGN KEY (story_id, step_id) REFERENCES story_step(story_id, id)',
        ),
      ),
      JSON.stringify(keys),
    );
    const owner = await h.participant();
    const a = await h.startedStory(owner, 2);
    const b = await h.startedStory(owner, 2);
    const theirs = await recordsOf(b.storyId);
    const mine = await recordsOf(a.storyId);
    const fresh = () => randomUUID();
    const call = `attempt_id = '${mine.attempt_id}'`;
    await refusedAcrossStories('story_tool_call', call, {
      effect_key: fresh(),
      attempt_id: theirs.attempt_id,
    });
    // The other story's attempt gets a tool call of its own, so only the story key can refuse the revision.
    const otherKey = fresh();
    await h.db.execute(
      sql.raw(
        `INSERT INTO story_tool_call SELECT (jsonb_populate_record(NULL::story_tool_call, to_jsonb(t) || '${JSON.stringify({ story_id: b.storyId, attempt_id: theirs.attempt_id, effect_key: otherKey, result_text_id: null })}'::jsonb)).* FROM story_tool_call t WHERE ${call} LIMIT 1`,
      ),
    );
    const revision = `step_id = '${mine.step_id}'`;
    for (const patch of [
      { path: fresh(), step_id: theirs.step_id },
      {
        path: fresh(),
        attempt_id: theirs.attempt_id,
        tool_call_key: otherKey,
      },
    ]) {
      await refusedAcrossStories('story_workspace_revision', revision, patch);
    }
  });

  it('SP-205 a passage, model call, tool call or workspace revision naming a text of another story is refused by the database, and a null text reference is admitted', async () => {
    const owner = await h.participant();
    const a = await h.startedStory(owner, 2);
    const b = await h.startedStory(owner, 2);
    const theirs = await recordsOf(b.storyId);
    const mine = await recordsOf(a.storyId);
    const fresh = () => randomUUID();
    await refusedAcrossStories('story_passage', `story_id = '${a.storyId}'`, {
      number: 99,
      text_id: theirs.text_id,
    });
    const call = `attempt_id = '${mine.attempt_id}'`;
    const modelCall = `operation_id = (SELECT operation_id FROM story_attempt WHERE id = '${mine.attempt_id}')`;
    for (const patch of [
      {
        id: fresh(),
        ordinal: 998,
        reservation_key: `model-call/${fresh()}/1`,
        input_text_id: theirs.text_id,
      },
      {
        id: fresh(),
        ordinal: 997,
        reservation_key: `model-call/${fresh()}/1`,
        result_text_id: theirs.text_id,
      },
    ]) {
      await refusedAcrossStories('model_call', modelCall, patch, /scope_id/);
    }
    await refusedAcrossStories('story_tool_call', call, {
      effect_key: fresh(),
      result_text_id: theirs.text_id,
    });
    await refusedAcrossStories(
      'story_workspace_revision',
      `step_id = '${mine.step_id}'`,
      { path: fresh(), text_id: theirs.text_id },
    );
    await h.db.execute(
      sql.raw(
        `INSERT INTO model_call SELECT (jsonb_populate_record(NULL::model_call, to_jsonb(t) || '{"id": "${randomUUID()}", "result_text_id": null, "ordinal": 999, "reservation_key": "model-call/${randomUUID()}/1"}'::jsonb)).* FROM model_call t WHERE ${modelCall} LIMIT 1`,
      ),
    );
  });
});

describe('access paths', () => {
  it('SP-165 every access path of the new tables has its index', async () => {
    const rows = await h.rows<{ indexname: string }>(
      `select indexname from pg_indexes where schemaname = 'public'
         and tablename like 'story\\_%'`,
    );
    const names = new Set(rows.map((r) => r.indexname));
    for (const name of [
      'story_passage_pkey',
      'story_passage_story_id_number_desc_idx',
      'story_choice_pkey',
      'story_step_story_id_base_key',
      'story_attempt_step_id_number_key',
      'story_attempt_operation_id_idx',
      'story_attempt_one_non_final_idx',
      'story_attempt_recovery_idx',
      'story_tool_call_pkey',
      'story_workspace_revision_pkey',
      'story_workspace_revision_step_id_revision_idx',
      'story_document_class_pkey',
    ]) {
      assert.ok(names.has(name), `missing index ${name}`);
    }
  });
});
