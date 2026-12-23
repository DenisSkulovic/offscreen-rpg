// Specification: work that finishes after the story was erased, SP-204 (PROPOSAL "Late work after a
// story is erased"; R1 is the first SP-204 case in erasure.integration.ts). Each case holds the story root lock in one connection while the work waits for it
// in another, so the interleaving is exact: the wait is observed in `pg_locks`, never slept.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@offscreen/db';
import { createStoryTransactionServices } from '@offscreen/stories';
import { eraseScope } from '@offscreen/text-versioning/store';
import { createAttemptEndServices } from '../../../src/story-play.module.js';
import { commitChanges } from '../../../src/workspace/file-commit.js';
import { createProfilePinServices } from '@offscreen/storyteller';
import { stepToolBindings } from '../../../src/workspace/step-tools.js';
import { createToolRuntime } from '../../../src/workspace/tool-runtime.js';
import { prepareText, putText, StoryErased } from '../../../src/text.js';
import {
  provision,
  submitting,
  type Harness,
  type Participant,
} from '../harness.js';
import { isRefusal, type Result } from '../target.js';
import { tablesContaining } from './stored-data.js';

const { stories } = createStoryTransactionServices();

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

async function choosing(owner: Participant, storyId: string) {
  const maximum = await h.maximumFor(owner, storyId);
  granted(
    await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
  );
  const id = h.started.at(-1);
  assert.ok(id !== undefined);
  return id;
}

/** A story at passage 1 with a continuation attempt admitted (not run). */
async function admitted() {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  return { storyId, attemptId: await choosing(owner, storyId) };
}

/** What erasure does under the lock, without the lock: the scope, then a request on each attempt. */
async function eraseInline(tx: Tx, storyId: string, withRequest = true) {
  await eraseScope(tx, storyId);
  if (withRequest) {
    await tx.execute(sql`
      update story_attempt set cancel_requested_at = now()
      where step_id in (select id from story_step where story_id = ${storyId})`);
  }
}

/** Holds the story's lock in its own connection until `finish` runs `action` and commits. */
function holdingRoot(storyId: string) {
  let proceed!: (action: (tx: Tx) => Promise<void>) => void;
  const next = new Promise<(tx: Tx) => Promise<void>>((resolve) => {
    proceed = resolve;
  });
  let locked!: () => void;
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const done = h.db.transaction(async (tx) => {
    await stories.lockRoot(tx, storyId);
    locked();
    await (
      await next
    )(tx);
  });
  return {
    ready,
    finish: (action: (tx: Tx) => Promise<void>) => {
      proceed(action);
      return done;
    },
  };
}

/** Resolves once another connection waits for a lock. */
async function lockWaiting(): Promise<void> {
  for (let i = 0; i < 500; i += 1) {
    const [row] = await h.rows<{ n: string }>(
      // Only this case's database: other test files wait for locks on the same server.
      `select count(*)::text as n from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where not l.granted and a.datname = current_database()`,
    );
    if (Number(row?.n) > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('no connection waited for the story lock');
}

async function liveTexts(storyId: string): Promise<number> {
  const [row] = await h.rows<{ n: string }>(
    'select count(*)::text as n from stored_text where scope_id = $1 and erased_at is null',
    [storyId],
  );
  return Number(row?.n);
}

describe('late work after erasure', () => {
  it('R1b erasure commits while settlement waits for the story lock: settlement sees it after the lock', async () => {
    const { storyId, attemptId } = await admitted();
    const late = `late${randomUUID().replaceAll('-', '')}`;
    let held: ReturnType<typeof holdingRoot> | undefined;
    const run = h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: late })),
      {
        at: 'after_answer',
        call: 1,
        run: async () => {
          held = holdingRoot(storyId);
          await held.ready;
        },
      },
    );
    await lockWaiting();
    assert.ok(held !== undefined);
    await held.finish((tx) => eraseInline(tx, storyId));

    assert.deepEqual(await run, { state: 'failed', reason: 'cancelled' });
    assert.deepEqual(await tablesContaining(h, late), []);
    const [row] = await h.rows<{
      state: string;
      result_text_id: string | null;
    }>(
      'select state, result_text_id from model_call where operation_id = (select operation_id from story_attempt where id = $1)',
      [attemptId],
    );
    assert.deepEqual(row, { state: 'settled', result_text_id: null });
  });

  it('R1c an attempt with no cancellation request settles into an erased story and returns cancelled', async () => {
    const { storyId, attemptId } = await admitted();
    const late = `late${randomUUID().replaceAll('-', '')}`;
    const end = await h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: late })),
      {
        at: 'after_answer',
        call: 1,
        run: () => h.eraseWithoutRequest(storyId),
      },
    );
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.deepEqual(await tablesContaining(h, late), []);
  });

  it('R1d a writer that skips its check meets the store backstop and never gets a live id', async () => {
    const { storyId } = await admitted();
    await h.play.eraseStory(storyId);
    const before = await liveTexts(storyId);
    await assert.rejects(
      h.db.transaction(async (tx) => {
        await stories.lockRoot(tx, storyId);
        return putText(tx, storyId, await prepareText('written too late'));
      }),
      StoryErased,
    );
    assert.equal(await liveTexts(storyId), before);
  });

  it('R2 erasure after the result was stored: the text reads erased and publication is cancelled', async () => {
    const { storyId, attemptId } = await admitted();
    const sealed = h.storyteller(submitting({ text: 'sealed text' }));
    assert.equal(
      (await h.runAttempt(attemptId, sealed, { at: 'after_seal' })).state,
      'interrupted',
    );
    // Publication reads the sealed texts, then waits for the lock; the scope is erased meanwhile
    // (a request is not recorded on the attempt).
    const held = holdingRoot(storyId);
    await held.ready;
    const run = h.runAttempt(attemptId, sealed);
    await lockWaiting();
    await held.finish((tx) => eraseInline(tx, storyId, false));
    const end = await run;
    assert.deepEqual(end, { state: 'interrupted' });
    assert.equal(await liveTexts(storyId), 0);
    const passages = await h.rows<{ n: string }>(
      'select count(*)::text as n from story_passage where story_id = $1 and number = 2',
      [storyId],
    );
    assert.equal(passages[0]?.n, '0');
  });

  it('R2b a sealed attempt whose texts were erased before publication reads them is cancelled, not an error', async () => {
    const { storyId, attemptId } = await admitted();
    const sealed = h.storyteller(submitting({ text: 'sealed text' }));
    assert.equal(
      (await h.runAttempt(attemptId, sealed, { at: 'after_seal' })).state,
      'interrupted',
    );
    await h.db.transaction(async (tx) => {
      await stories.lockRoot(tx, storyId);
      await eraseInline(tx, storyId, false);
    });
    assert.deepEqual(
      await createAttemptEndServices(h.internals.config).publishPassage.publish(
        attemptId,
        `execution-${attemptId}`,
      ),
      { state: 'cancelled' },
    );
  });

  it('R3c a write_file tool call into an erased story: the agent receives cancelled and no revision is committed', async () => {
    const { storyId, attemptId } = await admitted();
    const [row] = await h.rows<{ step_id: string }>(
      'select step_id from story_attempt where id = $1',
      [attemptId],
    );
    assert.ok(row !== undefined);
    const runtime = createToolRuntime({
      db: h.db,
      storyId,
      attemptId,
      signal: new AbortController().signal,
      bindings: await stepToolBindings({
        db: h.db,
        storyId,
        stepId: row.step_id,
        attemptId,
        skillSources: createProfilePinServices().skillSources,
      }),
    });
    const [before] = await h.rows<{ n: string }>(
      'select count(*)::text as n from story_workspace_revision where story_id = $1',
      [storyId],
    );
    await h.db.transaction(async (tx) => {
      await stories.lockRoot(tx, storyId);
      await eraseInline(tx, storyId, false);
    });
    const outcome = await runtime.invokeTool({
      ordinal: 1,
      toolName: 'write_file',
      toolCallId: 'c1',
      effectKey: `${attemptId}:e1`,
      input: { path: 'late.md', content: 'late words' },
    });
    assert.deepEqual(outcome, { kind: 'cancelled', effect: 'none' });
    const [revisions] = await h.rows<{ n: string }>(
      'select count(*)::text as n from story_workspace_revision where story_id = $1',
      [storyId],
    );
    assert.equal(revisions?.n, before?.n);
    assert.equal(await liveTexts(storyId), 0);
  });

  it('R3 a workspace revision races an erasure: no live text, the revision is not committed', async () => {
    const { storyId, attemptId } = await admitted();
    const [step] = await h.rows<{ step_id: string }>(
      'select step_id from story_attempt where id = $1',
      [attemptId],
    );
    assert.ok(step !== undefined);
    const held = holdingRoot(storyId);
    await held.ready;
    const commit = commitChanges(
      {
        db: h.db,
        storyId,
        stepId: step.step_id,
        attemptId,
        call: { effectKey: 'k', tool: 'write_file', inputDigest: 'd' },
      },
      () => undefined,
      [{ path: 'a.md', text: await prepareText('late revision') }],
    );
    const refused = assert.rejects(commit, StoryErased);
    await lockWaiting();
    await held.finish((tx) => eraseInline(tx, storyId));
    await refused;
    const [revisions] = await h.rows<{ n: string }>(
      'select count(*)::text as n from story_workspace_revision where step_id = $1',
      [step.step_id],
    );
    assert.equal(revisions?.n, '0');
    assert.equal(await liveTexts(storyId), 0);
  });

  it('R3b a tool whose effect already happened races an erasure: the row has no result text and the agent receives cancelled', async () => {
    const { storyId, attemptId } = await admitted();
    const runtime = createToolRuntime({
      db: h.db,
      storyId,
      attemptId,
      signal: new AbortController().signal,
      bindings: [
        {
          name: 'write_file',
          kind: 'write',
          definition: {
            description: 'writes a file',
            inputSchema: z.object({}),
          },
          invoke: async () => {
            await h.play.eraseStory(storyId);
            return {
              outcome: { kind: 'ok', output: 'late result' },
              disposition: { kind: 'known-applied', receiptRef: 'r' },
            };
          },
        },
      ],
    });
    const outcome = await runtime.invokeTool({
      ordinal: 1,
      toolName: 'write_file',
      toolCallId: 'c1',
      effectKey: 'k3b',
      input: {},
    });
    assert.deepEqual(outcome, { kind: 'cancelled', effect: 'applied' });
    const [row] = await h.rows<{ result_text_id: string | null }>(
      'select result_text_id from story_tool_call where attempt_id = $1 and effect_key = $2',
      [attemptId, 'k3b'],
    );
    assert.equal(row?.result_text_id, null);
  });

  it('R4 a model input write races an erasure: no live input text and the model is never called', async () => {
    const { storyId, attemptId } = await admitted();
    const storyteller = h.storyteller(submitting({ text: 'never asked' }));
    const held = holdingRoot(storyId);
    await held.ready;
    const run = h.runAttempt(attemptId, storyteller);
    await lockWaiting();
    await held.finish((tx) => eraseInline(tx, storyId, false));
    const end = await run;
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.equal(storyteller.requests.length, 0);
    assert.equal(await liveTexts(storyId), 0);
    const [row] = await h.rows<{ n: string }>(
      'select count(*)::text as n from model_call where operation_id = (select operation_id from story_attempt where id = $1)',
      [attemptId],
    );
    assert.equal(row?.n, '0');
  });

  it('erasure reads every text of a multi-level delta chain as erased and leaves no frame', async () => {
    const { storyId } = await admitted();
    const base = Array.from(
      { length: 200 },
      (_, i) => `line ${String(i)} of a long passage`,
    ).join('\n');
    const ids: string[] = [];
    let previous: { id: string; text: string } | undefined;
    await h.db.transaction(async (tx) => {
      await stories.lockRoot(tx, storyId);
      for (let level = 0; level < 5; level += 1) {
        const text = `${base}\nrevision ${String(level)}`;
        const id = await putText(
          tx,
          storyId,
          await prepareText(text, previous),
        );
        ids.push(id);
        previous = { id, text };
      }
    });
    const [deep] = await h.rows<{ depth: number }>(
      'select max(depth) as depth from stored_text where scope_id = $1 and id = any($2::uuid[])',
      [storyId, ids],
    );
    assert.ok((deep?.depth ?? 0) >= 3, 'the chain is at least three deep');

    await h.play.eraseStory(storyId);

    const rows = await h.rows<{
      erased_at: string | null;
      payload: unknown;
      base_id: string | null;
    }>(
      'select erased_at, payload, base_id from stored_text where scope_id = $1 and id = any($2::uuid[])',
      [storyId, ids],
    );
    assert.equal(rows.length, ids.length);
    assert.ok(
      rows.every(
        (r) => r.erased_at !== null && r.payload === null && r.base_id === null,
      ),
    );
  });
});
