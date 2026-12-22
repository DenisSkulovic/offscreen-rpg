// Specification: the Storyteller's step (SP-50 to SP-60, SP-64).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
// The workspace tools are Agents' bindings (AGT-58); a file is read before it is overwritten or edited.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  call,
  MODEL_FAILURE,
  provision,
  submitting,
  tools,
  UNKNOWN_OUTCOME,
  type Fault,
  type Harness,
  type Participant,
  type ScriptedStep,
  type ScriptedStoryteller,
} from '../harness.js';
import {
  isRefusal,
  SKILL_TOOLS,
  STORYTELLER_TOOLS,
  type InspectionStep,
  type Mode,
  type Proposal,
  type Result,
  type StoryView,
} from '../target.js';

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
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode,
      maximum: h.policy.opening[mode].cap,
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
      maximum: await h.maximumFor(owner, storyId),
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
  if (continuation?.state !== 'failed') {
    assert.fail(
      `the continuation is ${continuation?.state ?? 'absent'}, not failed`,
    );
  }
  return continuation;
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
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-50 starts the attempt once after the admission commits, and a repeated command starts nothing more', async () => {
    const owner = await h.participant();
    const clientKey = randomUUID();
    const input = {
      clientKey,
      mode: 'scripted' as const,
      maximum: h.policy.opening.scripted.cap,
      prompt: PROMPT,
    };
    const count = h.started.length;
    const first = admitted(await h.play.start(owner, input));
    const attemptId = attemptStartedSince(h, count);
    const state = await h.play.readStart(owner, clientKey);
    assert.deepEqual(state, {
      state: 'being_started',
      storyId: first.storyId,
      step: { state: 'writing', activity: 'orienting' },
    });
    const repeated = admitted(await h.play.start(owner, input));
    assert.equal(repeated.replayed, true);
    assert.deepEqual(h.started.slice(count), [attemptId]);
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

  it('SP-52 a profile changed after admission refuses the attempt before its first model call', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    await h.reviseProfile(storyId);
    const storyteller = h.storyteller(submitting({}));
    const end = await h.runAttempt(attemptId, storyteller);
    assert.equal(end.state, 'failed');
    assert.equal(storyteller.requests.length, 0);
    assert.deepEqual(storyteller.sends, []);
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(view.passage, null);
    assert.equal(view.continuation?.state, 'failed');
  });

  it('SP-53 a continuation input holds the direction, the latest passage, the chosen option and the documents at hand, and no other document', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps(
        {
          'hand.md': 'AT-HAND-MARKER the brass key.',
          'rest.md': 'LIBRARY-ONLY-MARKER the cellar.',
        },
        {
          options: [
            { label: 'Open the door', risk: 'it creaks' },
            { label: 'Wait' },
          ],
          publish: [
            { file: 'hand.md', path: 'world/key.md', spoiler: false },
            { file: 'rest.md', path: 'world/cellar.md', spoiler: false },
          ],
          atHand: ['world/key.md'],
        },
        'The door is ajar.',
      ),
    );
    const attemptId = await choose(h, owner, storyId, 1, 0);
    const storyteller = h.storyteller(submitting({ text: 'It opens.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller)).state,
      'published',
    );
    const first = requestText(requestAt(storyteller, 0));
    assert.ok(first.includes(PROMPT), 'the direction, verbatim');
    assert.ok(first.includes('The door is ajar.'), 'the latest passage');
    assert.ok(
      first.includes('Open the door') && first.includes('it creaks'),
      'the chosen option with its risk',
    );
    assert.ok(first.includes('AT-HAND-MARKER'), 'the document at hand');
    assert.ok(
      !first.includes('LIBRARY-ONLY-MARKER'),
      'no other Library document',
    );
  });

  it('SP-54 a profile without skills is offered exactly the interface tools and no skill tool', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller);
    assert.deepEqual(
      [...requestAt(storyteller, 0).tools].sort(),
      [...STORYTELLER_TOOLS].sort(),
    );
  });

  it('SP-54 a profile with skills is also offered the skill tools', async () => {
    const owner = await h.participant();
    const profile = await h.skilledProfile(owner);
    const count = h.started.length;
    admitted(
      await h.play.start(owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
        prompt: PROMPT,
        profile: { id: profile.id, revision: profile.revision },
      }),
    );
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptStartedSince(h, count), storyteller);
    assert.deepEqual(
      [...requestAt(storyteller, 0).tools].sort(),
      [...STORYTELLER_TOOLS, ...SKILL_TOOLS].sort(),
    );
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
          publish: [
            { file: 'secret.md', path: 'world/secret-a.md', spoiler: false },
          ],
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
      await h.play.start(owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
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

  it('SP-56 a search names the document and its version, and finding nothing is a successful empty answer', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps(
        { 'lamp.md': 'The brass lantern hums.' },
        {
          publish: [
            { file: 'lamp.md', path: 'world/lighthouse.md', spoiler: false },
          ],
        },
      ),
    );
    const attemptId = await choose(h, owner, storyId, 1);
    const searching = h.storyteller([
      tools(call('library_search', { query: 'lantern' })),
      tools(call('library_search', { query: 'zyzzyva' })),
      ...submitting({ text: 'It hums.' }),
    ]);
    assert.equal((await h.runAttempt(attemptId, searching)).state, 'published');
    const found = requestAt(searching, 1).messages.at(-1)?.content ?? '';
    assert.ok(found.includes('world/lighthouse.md'));
    assert.match(found, /version/);
    const nothing = requestAt(searching, 2).messages.at(-1)?.content ?? '';
    assert.ok(!nothing.includes('world/lighthouse.md'));
    assert.match(nothing, /"matches":\s*\[\s*\]/);
    // The searches ran in the step after the opening one.
    const step = (await stepsOf(h, owner, storyId)).at(-1);
    const searches =
      step?.attempts[0]?.toolCalls.filter((c) => c.name === 'library_search') ??
      [];
    assert.deepEqual(
      searches.map((c) => c.state),
      ['applied', 'applied'],
    );
  });

  it('SP-57 a tool effect whose attempt is resumed applies once', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Once.' }));
    // The crash comes after the write was applied and before the next call is sent. A crash after a
    // send would leave that call possibly sent, which SP-58 holds rather than sends again.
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

  it('SP-57 a write whose effect is unknown holds the attempt and is resolved, never repeated', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Unknown once.' }));
    assert.deepEqual(
      await h.runAttempt(attemptId, storyteller, {
        at: 'tool_unknown',
        call: 1,
      }),
      { state: 'held' },
    );
    assert.deepEqual(
      admitted(await h.play.readStory(owner, storyId)).continuation,
      { state: 'held' },
    );
    await h.recover({ executionEnded: true });
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    const step = await firstStep(h, owner, storyId);
    assert.deepEqual(
      step.workspace
        .filter((file) => file.path === 'passage.md')
        .map((file) => [file.revision, file.text]),
      [[1, 'Unknown once.']],
    );
  });

  it('SP-60 a Storyteller that never submits ends at the step limit as a known failure, reported as a work limit', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const limit = h.policy.opening.scripted.steps;
    const storyteller = h.storyteller(
      Array.from({ length: limit + 3 }, () => tools(call('library_list', {}))),
    );
    const end = await h.runAttempt(attemptId, storyteller);
    assert.deepEqual(end, { state: 'failed', reason: 'work_limit' });
    assert.ok(
      storyteller.requests.length > 0 && storyteller.requests.length <= limit,
    );
    assert.ok(storyteller.sends.every((sends) => sends <= 1));
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(failedOf(view).reason, 'work_limit');
  });

  it('SP-60 an unknown model outcome at the end of the work holds the attempt instead of failing it', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      tools(call('library_list', {})),
      UNKNOWN_OUTCOME,
    ]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'held',
    });
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.deepEqual(view.continuation, { state: 'held' });
  });

  it('SP-60 nothing is sent once the deadline has passed, and the failure is known', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    // The deadline runs from the moment the attempt begins running (SP-197), so the clock passes it
    // while the first call is being prepared, before anything is sent.
    const storyteller = h.storyteller([
      {
        kind: 'advance_clock',
        ms: h.policy.opening.scripted.deadlineMs + 1,
      },
      ...submitting({}),
    ]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'failed',
      reason: 'deadline',
    });
    assert.ok(storyteller.sends.every((sends) => sends === 0));
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(
      view.continuation?.state === 'failed' ? view.continuation.reason : null,
      'deadline',
    );
  });

  it('SP-64 a cancellation stops new calls, settles the call in flight and keeps the workspace', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      tools(call('write_file', { path: 'passage.md', content: 'Kept.' })),
      tools(call('library_list', {})),
      ...submitting({}),
    ]);
    const fault: Fault = { at: 'cancel', afterCall: 2 };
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
  });

  for (const [reason, stop] of [
    [
      'cancelled',
      (attemptId: string) =>
        h.db.execute(
          sql`update story_attempt set cancel_requested_at = now() where id = ${attemptId}`,
        ),
    ],
    [
      'deadline',
      () => {
        h.clock.advance(h.policy.opening.scripted.deadlineMs + 1);
        return Promise.resolve();
      },
    ],
  ] as const) {
    it(`SP-64 MEX-27 a call sent by a process that died is settled at its reservation when the rerun fails as ${reason}`, async () => {
      const owner = await h.participant();
      const { attemptId } = await begin(h, owner);
      const storyteller = h.storyteller(submitting({}));
      const died = await h.runAttempt(attemptId, storyteller, {
        at: 'after_send',
        call: 1,
      });
      assert.equal(died.state, 'interrupted');
      await stop(attemptId);
      assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
        state: 'failed',
        reason,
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
  }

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

  it('SP-64 a participant who lost play capability gets settlement but no read, retry or publication', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const member: Participant = await h.addMember(storyId, owner, [
      'read',
      'play',
    ]);
    const attemptId = await choose(h, member, storyId, 1);
    await h.removeMember(storyId, owner, member);
    const storyteller = h.storyteller(submitting({}));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'cancel',
      afterCall: 1,
    });
    assert.notEqual(end.state, 'published');
    assert.notEqual(
      (await h.operationOf(attemptId))?.state,
      'open',
      'the expense is settled',
    );
    assert.deepEqual(await h.play.readStory(member, storyId), {
      refused: 'not_found',
    });
    assert.deepEqual(
      await h.play.retry(member, {
        storyId,
        attemptId,
        maximum: h.policy.continuation.scripted.cap,
      }),
      { refused: 'not_found' },
    );
    assert.equal(
      admitted(await h.play.listPassages(owner, storyId)).items.length,
      1,
    );
  });
});
