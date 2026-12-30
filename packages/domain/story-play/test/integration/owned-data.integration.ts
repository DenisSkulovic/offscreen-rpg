// Specification: the data Story Play owns, SP-160, SP-163 and SP-205, and its serialization with
// Stories and Usage, SP-176 (VERIFICATION.md, Integration).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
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
import { isRefusal, type Result } from '../fixtures/target.js';
import { sql } from 'drizzle-orm';
import { tablesContaining } from '../fixtures/stored-data.js';
import { holdStory } from '../fixtures/story-lock.js';
import { startWithOpening } from '../fixtures/start-opening.js';

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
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

async function beginStory(owner: Participant) {
  const started = granted(
    await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: 'A river that runs uphill.',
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

describe('identity of the stored records', () => {
  it('SP-160 a story has one passage of a number', async () => {
    const { storyId } = await h.startedStory(await h.participant(), 2);
    await assert.rejects(
      h.exec(
        'insert into story_passage select (jsonb_populate_record(p, \'{"title": "Another"}\')).* from story_passage p where story_id = $1 and number = 2',
        [storyId],
      ),
      { constraint: 'story_passage_pkey' },
    );
  });

  it('SP-160 a story has one step from a base', async () => {
    const { storyId } = await h.startedStory(await h.participant(), 2);
    await assert.rejects(
      h.exec(
        `insert into story_step (id, story_id, base, kind, configuration_revision, capture)
         select gen_random_uuid(), story_id, base, kind, configuration_revision, capture
           from story_step where story_id = $1 and base = 1`,
        [storyId],
      ),
      { constraint: 'story_step_story_id_base_key' },
    );
  });

  it('SP-160 a step has one attempt of an ordinal', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await beginStory(owner);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const maximum = h.policy.opening.scripted.cap;
    granted(await h.play.retry(owner, { storyId, attemptId, maximum }));
    await assert.rejects(
      h.exec('update story_attempt set number = 1 where id = $1', [
        lastAttempt(),
      ]),
      { constraint: 'story_attempt_step_id_number_key' },
    );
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
    try {
      await h.recover({ executionEnded: true });
    } finally {
      h.clock.advance(-400 * DAY);
    }

    assert.notDeepEqual(
      await tablesContaining(h, note),
      [],
      'the workspace record was removed',
    );
  });
});

describe('serialization with Stories and Usage', () => {
  /** Starts both, `first` ahead of `second` in line for the story's lock, and lets them go. */
  async function inLine<A, B>(
    storyId: string,
    first: () => Promise<A>,
    second: () => Promise<B>,
  ): Promise<[A, B]> {
    const held = await holdStory(h, storyId);
    const ahead = first();
    await h.waitUntilBlocked(1);
    const behind = second();
    await h.waitUntilBlocked(2);
    await held.finish();
    return Promise.all([ahead, behind]);
  }

  /** A story at passage 1 with a member who may play it, and their next choice. */
  async function storyWithPlayer() {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const member = await h.addMember(storyId, owner, ['read', 'play']);
    const maximum = await h.maximumFor(member, storyId);
    return {
      storyId,
      remove: () => h.removeMember(storyId, owner, member),
      choose: () =>
        h.play.choose(member, { storyId, passage: 1, option: 0, maximum }),
    };
  }

  it('SP-176 a command that waited while its member was removed is refused and starts nothing', async () => {
    const { storyId, remove, choose: ask } = await storyWithPlayer();
    const started = h.started.length;
    const [, answer] = await inLine(storyId, remove, ask);
    assert.deepEqual(answer, { refused: 'not_found' });
    assert.equal(h.started.length, started);
    assert.deepEqual(
      await h.rows(
        'select 1 from story_step where story_id = $1 and base = 1',
        [storyId],
      ),
      [],
    );
  });

  it('SP-176 SP-64 a command admitted just before its member was removed publishes nothing', async () => {
    const { storyId, remove, choose: ask } = await storyWithPlayer();
    const [answer] = await inLine(storyId, ask, remove);
    granted(answer);
    const storyteller = h.storyteller(submitting({}));
    assert.deepEqual(await h.runAttempt(lastAttempt(), storyteller), {
      state: 'failed',
      reason: 'cancelled',
    });
    assert.deepEqual(
      await h.rows('select number from story_passage where story_id = $1', [
        storyId,
      ]),
      [{ number: 1 }],
    );
  });

  it('SP-176 concurrent commands of one payer on different stories all complete and are admitted', async () => {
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
  });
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
  it('SP-205 a tool call or workspace revision naming a turn, attempt or step of another story, and an attempt keyed outside its step or without its turn, are refused by the database', async () => {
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
    assert.ok(
      keys.some((k) =>
        k.definition.includes(
          'FOREIGN KEY (story_id, id) REFERENCES agent_turn(scope_id, id)',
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
    const call = `turn_id = '${mine.attempt_id}'`;
    await refusedAcrossStories(
      'agent_tool_call',
      call,
      { effect_key: fresh(), turn_id: theirs.attempt_id },
      /scope_id/,
    );
    // The other story's attempt gets a tool call of its own, so only the story key can refuse the revision.
    const otherKey = fresh();
    await h.db.execute(
      sql.raw(
        `INSERT INTO agent_tool_call SELECT (jsonb_populate_record(NULL::agent_tool_call, to_jsonb(t) || '${JSON.stringify({ scope_id: b.storyId, turn_id: theirs.attempt_id, effect_key: otherKey, result_text_id: null })}'::jsonb)).* FROM agent_tool_call t WHERE ${call} LIMIT 1`,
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
    const call = `turn_id = '${mine.attempt_id}'`;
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
    await refusedAcrossStories(
      'agent_tool_call',
      call,
      { effect_key: fresh(), result_text_id: theirs.text_id },
      /scope_id/,
    );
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

describe('the words in the rows', () => {
  /** A change of each column that an erasure empties. */
  const changes = [
    "update story_passage set title = 'Again' where story_id = $1",
    'update story_passage set options = \'[{"label": "Again"}]\' where story_id = $1',
    'update story_passage set at_hand = \'["again.md"]\' where story_id = $1',
    "update story_step set capture = capture - 'references' where story_id = $1",
    "update story_workspace_revision set path = 'again.md' where story_id = $1",
  ];
  const emptyings = [
    "update story_passage set options = '[]' where story_id = $1",
    'update story_workspace_revision set path = gen_random_uuid()::text where story_id = $1',
  ];
  const refusal = /only as an erasure/;

  it('SP-345 SP-161 the database refuses to empty them while the story lives, and any other change once it is erased', async () => {
    const { storyId } = await h.startedStory(await h.participant(), 1);
    for (const change of [...changes, ...emptyings]) {
      await assert.rejects(h.exec(change, [storyId]), refusal, change);
    }

    await h.play.eraseStory(storyId);

    for (const change of changes) {
      await assert.rejects(h.exec(change, [storyId]), refusal, change);
    }
  });
});

describe('the words of a living story', () => {
  /** Exactly the change an erasure makes of each column (SP-318). */
  const emptyings = {
    passage:
      "update story_passage set title = '', options = '[]', at_hand = '[]' where story_id = $1",
    capture: `update story_step set capture = jsonb_set(capture, '{references}', (
        select coalesce(jsonb_agg(jsonb_set(r.value, '{alias}', '""') order by r.n), '[]')
        from jsonb_array_elements(capture -> 'references') with ordinality as r(value, n)))
      where story_id = $1`,
  };

  it('SP-345 SP-161 the database refuses to empty a passage or a reference name exactly as an erasure would', async () => {
    const owner = await h.participant();
    const reference = await h.referenceLibrary(owner, 'Old maps');
    await reference.publish('world/old.md', 'Old lore.');
    const { storyId } = granted(
      await startWithOpening(h, owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
        prompt: 'A river that runs uphill.',
        references: [reference.libraryId],
      }),
    );
    const kept = 'world/river.md';
    const storyteller = h.storyteller([
      tools(call('write_file', { path: kept, content: 'Uphill.' })),
      ...submitting({
        title: 'The river',
        publish: [{ file: kept, path: kept }],
        atHand: [kept],
      }),
    ]);
    assert.equal(
      (await h.runAttempt(lastAttempt(), storyteller)).state,
      'published',
    );

    for (const [column, emptying] of Object.entries(emptyings)) {
      await assert.rejects(
        h.exec(emptying, [storyId]),
        /only as an erasure/,
        column,
      );
    }
  });

  const look = `'{"format": 1, "base": "#000000"}'`;
  /** A story whose passage 1 holds a look, planted past the guard, which lets none be set. */
  async function storyWithLook() {
    const { storyId } = await h.startedStory(await h.participant(), 1);
    await h.exec(
      'alter table story_passage disable trigger story_passage_guard_words',
    );
    await h.exec(
      `update story_passage set scene = ${look} where story_id = $1`,
      [storyId],
    );
    await h.exec(
      'alter table story_passage enable trigger story_passage_guard_words',
    );
    return storyId;
  }
  const looksOf = async (storyId: string) =>
    await h.rows('select scene from story_passage where story_id = $1', [
      storyId,
    ]);
  const changesOfLook = [
    `update story_passage set scene = '{"format": 1}' where story_id = $1`,
    'update story_passage set scene = null where story_id = $1',
  ];

  it('SP-399 an erasure empties the look, and the database refuses any other change of it', async () => {
    const storyId = await storyWithLook();
    for (const change of changesOfLook) {
      await assert.rejects(h.exec(change, [storyId]), /only as an erasure/);
    }
    await h.play.eraseStory(storyId);
    assert.deepEqual(await looksOf(storyId), [{ scene: null }]);
    await assert.rejects(
      h.exec(changesOfLook[0] ?? '', [storyId]),
      /only as an erasure/,
    );
  });

  it('SP-399 SP-318 the erasure of the release before, which names no look, empties it too', async () => {
    const storyId = await storyWithLook();
    await h.exec('update text_scope set erased_at = now() where id = $1', [
      storyId,
    ]);
    await h.exec(
      "update story_passage set title = '', options = '[]', at_hand = '[]' where story_id = $1",
      [storyId],
    );
    assert.deepEqual(await looksOf(storyId), [{ scene: null }]);
  });
});
