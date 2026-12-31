// Specification: the Storyteller's step (SP-50 to SP-60, SP-64).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
// The workspace tools are Agents' bindings (AGT-58); a file is read before it is overwritten or edited.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createPlannedSpans } from '@offscreen/observability/planned-span';
import {
  call,
  MODEL_FAILURE,
  provision,
  submitting,
  tools,
  type Fault,
  type Harness,
  type Participant,
  type ScriptedStep,
  type ScriptedStoryteller,
} from '../fixtures/harness.js';
import {
  isRefusal,
  type InspectionStep,
  type Mode,
  type Proposal,
  type Result,
  type StoryView,
} from '../fixtures/target.js';
import { startWithOpening } from '../fixtures/start-opening.js';

const PROMPT = 'A lighthouse keeper finds a door in the cliff.';

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

function attemptStartedSince(h: Harness, count: number): string {
  assert.equal(h.started.length, count + 1, 'exactly one attempt was started');
  const id = h.started[count];
  if (id === undefined) {
    assert.fail('no attempt was started');
  }
  return id;
}

/** Everything one request shows the model, as one string. */
function requestText(request: {
  system: string;
  messages: readonly { content: string }[];
}): string {
  return [request.system, ...request.messages.map((m) => m.content)].join('\n');
}

/** Starts an inspected prompt story; the attempt is started but not yet run. */
async function begin(h: Harness, owner: Participant, mode: Mode = 'scripted') {
  const count = h.started.length;
  const started = admitted(
    await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode,
      prompt: PROMPT,
      inspect: true,
    }),
  );
  return { storyId: started.storyId, attemptId: attemptStartedSince(h, count) };
}

/** Starts an inspected story and runs its opening with the given steps. */
async function openStory(
  h: Harness,
  owner: Participant,
  steps: readonly ScriptedStep[] = submitting({}),
) {
  const { storyId, attemptId } = await begin(h, owner);
  const end = await h.runAttempt(attemptId, h.storyteller(steps));
  assert.deepEqual(end, { state: 'published', passage: 1 });
  return { storyId };
}

/** Chooses an option of the current passage; the attempt is started but not yet run. */
async function choose(
  h: Harness,
  owner: Participant,
  storyId: string,
  passage: number,
  option = 0,
) {
  const count = h.started.length;
  admitted(
    await h.play.choose(owner, {
      storyId,
      passage,
      option,
    }),
  );
  return attemptStartedSince(h, count);
}

/** A workspace write of `passage.md` and of each extra file, then one submission. */
function proposalSteps(
  files: Readonly<Record<string, string>>,
  submit: Partial<Proposal>,
  passage = 'The lamp gutters.',
): ScriptedStep[] {
  const writes = Object.entries(files).map(([path, text]) =>
    call('write_file', { path, content: text }),
  );
  return [
    tools(
      call('write_file', { path: 'passage.md', content: passage }),
      ...writes,
    ),
    tools(
      call('submit', {
        passage: { file: 'passage.md' },
        options: [{ label: 'Wait' }, { label: 'Go' }],
        publish: [],
        remove: [],
        atHand: [],
        ...submit,
      }),
    ),
  ];
}

async function stepsOf(
  h: Harness,
  developer: Participant,
  storyId: string,
): Promise<readonly InspectionStep[]> {
  const inspection = h.inspection(developer);
  if (inspection === null) {
    assert.fail('the development deployment offers inspection');
  }
  const steps = await inspection.listSteps(developer, storyId);
  if (isRefusal(steps)) {
    assert.fail(`inspection refused with ${steps.refused}`);
  }
  return steps;
}

async function firstStep(
  h: Harness,
  developer: Participant,
  storyId: string,
): Promise<InspectionStep> {
  const [step] = await stepsOf(h, developer, storyId);
  if (step === undefined) {
    assert.fail('the story has no step');
  }
  return step;
}

function failedOf(view: StoryView) {
  const continuation = view.continuation;
  if (continuation?.state !== 'failed' || !continuation.retry) {
    assert.fail(
      `the continuation is ${continuation?.state ?? 'absent'}, or has no retry`,
    );
  }
  const { reason, retry } = continuation;
  return { reason, retry };
}

async function operation(h: Harness, attemptId: string) {
  const found = await h.operationOf(attemptId);
  if (found === null) {
    assert.fail('the attempt has no Usage operation');
  }
  return found;
}

function requestAt(storyteller: ScriptedStoryteller, index: number) {
  const request = storyteller.requests[index];
  if (request === undefined) {
    assert.fail(`the Storyteller received no request ${String(index)}`);
  }
  return request;
}

/** The first call stopped before its send: its row and Usage attempt are released and nothing stays authorized (SP-207). */
async function assertReleasedUnsent(h: Harness, attemptId: string) {
  const [call] = await h.rows<{ state: string; usage: string | null }>(
    `select c.state, u.state as usage from model_call c
       join story_attempt a on a.operation_id = c.operation_id
       left join usage_attempt u on u.id = c.usage_attempt_id
      where a.id = $1 and c.ordinal = 1`,
    [attemptId],
  );
  assert.deepEqual(call, { state: 'released', usage: 'released' });
  const open = await h.rows(
    `select u.id from usage_attempt u join story_attempt a on a.operation_id = u.operation_id
      where a.id = $1 and u.state = 'authorized'`,
    [attemptId],
  );
  assert.deepEqual(open, []);
}

describe('the Storyteller step', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  const recorded = (attemptId: string) =>
    h.rows<{
      effect_key: string;
      tool: string;
      state: string;
      result_text_id: string | null;
    }>(
      `select effect_key, tool, state, result_text_id from agent_tool_call
        where turn_id = $1 and state = 'not_invoked' order by sequence`,
      [attemptId],
    );

  it('SP-250 SP-257 the calls of batches that ran no call are recorded once, without their input, also when the end is repeated', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const batch = Array.from({ length: 17 }, () => call('library_list', {}));
    const storyteller = h.storyteller([tools(...batch), ...submitting({})]);
    const published = { state: 'published', passage: 1 } as const;
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), published);
    const rows = await recorded(attemptId);
    assert.deepEqual(
      rows,
      batch.map((_, place) => ({
        effect_key: `${attemptId}:s1:c${String(place)}`,
        tool: 'library_list',
        state: 'not_invoked',
        result_text_id: null,
      })),
    );

    const { writePassage } = h.internals.workerServices();
    const again = (effectKey: string) =>
      writePassage.finish({
        attemptId,
        executionRef: `execution-${attemptId}`,
        mode: 'scripted',
        span: createPlannedSpans().plan(attemptId),
        finished: {
          kind: 'sealed',
          turnCode: 'ok',
          tally: { toolCalls: 18, refusedCalls: 17 },
          refused: [],
          unrun: [{ effectKey, tool: 'library_list', input: {} }],
        },
      });
    assert.deepEqual(await again(`${attemptId}:s1:c0`), published);
    assert.deepEqual(await recorded(attemptId), rows);

    // An end that runs after the story's erasure keeps a row without any of its text.
    const texts = () =>
      h.rows('select * from stored_text where scope_id = $1 order by id', [
        storyId,
      ]);
    await h.play.eraseStory(storyId);
    const erased = await texts();
    await again(`${attemptId}:s9:c0`);
    assert.deepEqual(await texts(), erased);
    assert.equal((await recorded(attemptId)).at(-1)?.result_text_id, null);
  });

  it('SP-250 SP-340 a call of a tool that was not offered is recorded as unknown, with a digest of its input only, and the passage is published', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      tools(
        Object.assign(call('library_list', { said: 'the hidden door' }), {
          name: 'made_up',
        }),
      ),
      ...submitting({}),
    ]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    const rows = await h.rows(
      `select * from agent_tool_call
       where turn_id = $1 and state = 'not_invoked'`,
      [attemptId],
    );
    assert.deepEqual(
      rows.map((row) => Reflect.get(Object(row), 'tool') as unknown),
      ['unknown'],
    );
    assert.doesNotMatch(JSON.stringify(rows), /hidden door|made_up/);
  });

  it('SP-51 an attempt run under another execution is refused with no effect', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller, undefined, {
      execution: 'another-execution',
    });
    assert.equal(storyteller.requests.length, 0, 'no model call');
    assert.deepEqual(storyteller.sends, []);
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(view.passage, null);
    assert.equal(view.continuation?.state, 'writing');
    assert.equal((await operation(h, attemptId)).sendPermits, 0);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
  });

  it('SP-55 a Library read sees no document of another story and no workspace of another step', async () => {
    const ownerA = await h.participant();
    const ownerB = await h.participant();
    const a = await openStory(
      h,
      ownerA,
      proposalSteps(
        { 'secret.md': 'A-LIBRARY-MARKER lantern' },
        {
          publish: [{ file: 'secret.md', path: 'world/secret-a.md' }],
        },
      ),
    );
    const secondA = await choose(h, ownerA, a.storyId, 1);
    const failing = h.storyteller([
      tools(
        call('write_file', {
          path: 'draft.md',
          content: 'A-WORKSPACE-MARKER',
        }),
      ),
      MODEL_FAILURE,
    ]);
    assert.equal((await h.runAttempt(secondA, failing)).state, 'failed');

    const { attemptId } = await begin(h, ownerB);
    const probing = h.storyteller([
      tools(
        call('library_search', { query: 'lantern' }),
        call('library_read', { path: 'world/secret-a.md' }),
        call('list_files', {}),
        call('read_file', { path: 'draft.md' }),
      ),
      ...submitting({}),
    ]);
    assert.equal((await h.runAttempt(attemptId, probing)).state, 'published');
    const afterProbe = requestText(requestAt(probing, 1));
    assert.ok(!afterProbe.includes('A-LIBRARY-MARKER'));
    assert.ok(!afterProbe.includes('A-WORKSPACE-MARKER'));
  });

  it('SP-55 a reference Library read sees nothing published to it after the base', async () => {
    const owner = await h.participant();
    const reference = await h.referenceLibrary(owner);
    await reference.publish('world/old.md', 'REF-OLD-MARKER');
    const count = h.started.length;
    admitted(
      await startWithOpening(h, owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        prompt: PROMPT,
        references: [reference.libraryId],
      }),
    );
    const attemptId = attemptStartedSince(h, count);
    await reference.publish('world/new.md', 'REF-NEW-MARKER');
    const storyteller = h.storyteller([
      tools(
        call('library_read', {
          path: 'world/old.md',
          library: reference.libraryId,
        }),
        call('library_read', {
          path: 'world/new.md',
          library: reference.libraryId,
        }),
      ),
      ...submitting({}),
    ]);
    assert.equal(
      (await h.runAttempt(attemptId, storyteller)).state,
      'published',
    );
    const afterReads = requestText(requestAt(storyteller, 1));
    assert.ok(afterReads.includes('REF-OLD-MARKER'));
    assert.ok(!afterReads.includes('REF-NEW-MARKER'));
  });

  it('SP-57 a tool effect whose attempt is resumed applies once', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Once.' }));
    // The crash comes after the write was applied and before the next call is sent. A crash after a
    // send would leave that call possibly sent, which SP-58 settles rather than sends again.
    const crash = await h.runAttempt(attemptId, storyteller, {
      at: 'before_send',
      call: 2,
    });
    assert.equal(crash.state, 'interrupted');
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    const step = await firstStep(h, owner, storyId);
    const writes = step.workspace.filter((file) => file.path === 'passage.md');
    assert.deepEqual(
      writes.map((file) => [file.revision, file.text]),
      [[1, 'Once.']],
    );
    assert.deepEqual(storyteller.sends, [1, 1]);
  });

  it('SP-50 SP-57 a tool call whose record cannot be stored ends the run, and the next one publishes without sending the step again', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Recorded late.' }));
    await h.exec(
      `create function refuse_record() returns trigger language plpgsql as
         $$ begin raise exception 'injected failure: no record'; end $$`,
    );
    await h.exec(
      `create trigger refuse_record before insert on agent_tool_call
         for each row execute function refuse_record()`,
    );
    try {
      await assert.rejects(
        h.runAttempt(attemptId, storyteller),
        /insert into "agent_tool_call"/,
      );
    } finally {
      await h.exec(`drop function refuse_record() cascade`);
    }
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    assert.equal(storyteller.sends[0], 1);
  });

  /** An opening whose only write was left unknown, and how its attempt ended. */
  async function unknownWrite() {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Unknown once.' }));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'tool_unknown',
      call: 1,
    });
    return { owner, storyId, storyteller, end };
  }

  it('SP-279 a write whose effect is unknown fails the attempt, and the turn does not continue', async () => {
    const { owner, storyId, storyteller, end } = await unknownWrite();
    assert.deepEqual(end, { state: 'failed', reason: 'model_failure' });
    assert.equal(storyteller.requests.length, 1);
    assert.deepEqual((await firstStep(h, owner, storyId)).workspace, []);
  });

  it('SP-43 the retry after an unknown write continues from what the workspace holds', async () => {
    const { owner, storyId } = await unknownWrite();
    const { retry } = failedOf(
      admitted(await h.play.readStory(owner, storyId)),
    );
    const again = admitted(await h.play.retry(owner, { storyId, ...retry }));
    const storyteller = h.storyteller(submitting({ text: 'Written once.' }));
    assert.deepEqual(await h.runAttempt(again.attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    const step = await firstStep(h, owner, storyId);
    assert.deepEqual(
      step.workspace.map((file) => [file.revision, file.text]),
      [[1, 'Written once.']],
    );
  });

  it('SP-64 SP-57 SP-69 a cancellation stops new calls, settles the call in flight and keeps the workspace', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      tools(call('write_file', { path: 'passage.md', content: 'Kept.' })),
      tools(call('library_list', {})),
      ...submitting({}),
    ]);
    const fault: Fault = {
      at: 'after_answer',
      call: 2,
      run: async () => {
        await h.db.execute(
          sql`update story_attempt set cancel_requested_at = now() where id = ${attemptId}`,
        );
      },
    };
    const end = await h.runAttempt(attemptId, storyteller, fault);
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.equal(
      storyteller.requests.length,
      2,
      'no model call after the cancellation',
    );
    assert.deepEqual(storyteller.sends, [1, 1]);
    const settled = await operation(h, attemptId);
    assert.equal(settled.state, 'failed');
    assert.equal(settled.charged, '246');
    const step = await firstStep(h, owner, storyId);
    assert.ok(
      BigInt(step.attempts[0]?.expense ?? '0') > 0n,
      'the settled call is not treated as zero expense',
    );
    assert.deepEqual(
      step.workspace.map((file) => [file.path, file.text]),
      [['passage.md', 'Kept.']],
    );
    assert.deepEqual(step.attempts[0]?.toolCalls, [
      { name: 'write_file', state: 'applied' },
      { name: 'library_list', state: 'not_invoked' },
    ]);
  });

  it.fails(
    'SP-277 an attempt whose work limits are no longer those it was admitted with sends nothing',
    async () => {
      const owner = await h.participant();
      const { attemptId } = await begin(h, owner);
      const storyteller = h.storyteller(submitting({}));
      const limits: { steps: number } = h.policy.opening.scripted;
      const admitted = limits.steps;
      limits.steps = admitted - 1;
      try {
        const end = await h.runAttempt(attemptId, storyteller);
        assert.equal(end.state, 'failed');
        assert.equal(storyteller.requests.length, 0);
      } finally {
        limits.steps = admitted;
      }
    },
  );

  it('SP-247 a run stopped from outside records no end, and the next run of its execution decides', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await assert.rejects(
      h.runAttempt(attemptId, storyteller, { at: 'cancel', afterCall: 1 }),
      { name: 'AbortError' },
    );
    const [stopped] = await h.rows(
      'select state, cancel_requested_at from story_attempt where id = $1',
      [attemptId],
    );
    assert.deepEqual(stopped, { state: 'running', cancel_requested_at: null });
    assert.equal((await operation(h, attemptId)).state, 'open');
    // The call that was sent and stopped has no kept result, and is not sent again.
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'failed',
      reason: 'model_failure',
    });
    assert.deepEqual(storyteller.sends, [1]);
    const { state, charged } = await operation(h, attemptId);
    assert.deepEqual([state, charged], ['failed', '123']);
  });

  it('SP-299 MEX-27 a call sent by a process that died is settled at its reservation when the cancelled attempt runs again', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    const died = await h.runAttempt(attemptId, storyteller, {
      at: 'after_send',
      call: 1,
    });
    assert.equal(died.state, 'interrupted');
    await h.db.execute(
      sql`update story_attempt set cancel_requested_at = now() where id = ${attemptId}`,
    );
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'failed',
      reason: 'cancelled',
    });
    assert.deepEqual(storyteller.sends, [1], 'nothing is sent again');
    const { state, charged } = await operation(h, attemptId);
    assert.deepEqual([state, charged], ['failed', '100000']);
    const rows = await h.rows(
      `select u.state, u.cost_basis from usage_attempt u
         join story_attempt a on a.operation_id = u.operation_id where a.id = $1`,
      [attemptId],
    );
    assert.deepEqual(rows, [{ state: 'settled', cost_basis: 'estimated' }]);
  });

  it('SP-64 SP-207 a revocation committed after the turn refreshed and before the authorization prevents the send, and the reservation is released', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const member: Participant = await h.addMember(storyId, owner, [
      'read',
      'play',
    ]);
    const attemptId = await choose(h, member, storyId, 1);
    const storyteller = h.storyteller(submitting({}));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'before_authorize',
      call: 1,
      run: () => h.removeMember(storyId, owner, member),
    });
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.ok(
      storyteller.sends.every((n) => n === 0),
      'nothing was sent',
    );
    assert.notEqual(
      (await h.operationOf(attemptId))?.state,
      'open',
      'the reservation is released',
    );
    await assertReleasedUnsent(h, attemptId);
  });

  it('SP-465 an account closed after the turn refreshed and before the authorization sends nothing, and the attempt ends cancelled', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const attemptId = await choose(h, owner, storyId, 1);
    const storyteller = h.storyteller(submitting({}));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'before_authorize',
      call: 1,
      run: () => h.closeAccount(owner),
    });
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.ok(
      storyteller.sends.every((n) => n === 0),
      'nothing was sent',
    );
    await assertReleasedUnsent(h, attemptId);
  });

  it('SP-465 an account closed while a call is under way has its attempt cancelled: nothing is published and the call is counted', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const attemptId = await choose(h, owner, storyId, 1);
    const storyteller = h.storyteller(submitting({ text: 'Never shown.' }));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'after_answer',
      call: 1,
      run: () => h.closeAccount(owner),
    });
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.deepEqual(storyteller.sends, [1]);
    const { state, charged } = await operation(h, attemptId);
    assert.equal(state, 'failed');
    assert.ok(BigInt(charged) > 0n, 'the cost of the call is counted');
    const [passages] = await h.rows<{ n: string }>(
      'select count(*)::text as n from story_passage where story_id = $1',
      [storyId],
    );
    assert.equal(passages?.n, '1');
  });

  it('SP-64 SP-207 an erasure committed after the turn refreshed and before the authorization prevents the send', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const attemptId = await choose(h, owner, storyId, 1);
    const storyteller = h.storyteller(submitting({}));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'before_authorize',
      call: 1,
      run: () => h.play.eraseStory(storyId),
    });
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.ok(
      storyteller.sends.every((n) => n === 0),
      'nothing was sent',
    );
    assert.notEqual((await h.operationOf(attemptId))?.state, 'open');
    await assertReleasedUnsent(h, attemptId);
  });
});
