// Specification: the step's private workspace (SP-70 to SP-74, SP-174).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
// The tool inputs used here ({ path }, { query }, {}) are the ones the interface implies;
// E1-INTERFACE.md fixes only the input of `write_file` and `submit`.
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
  type ScriptedStoryteller,
} from '../fixtures/harness.js';
import {
  isRefusal,
  type InspectionStep,
  type Proposal,
  type Result,
} from '../fixtures/target.js';
import { partsOf } from '../fixtures/parts.js';
import { holdStory } from '../fixtures/story-lock.js';
import { WorkspaceRepository } from '../../src/writing/turn/workspace/workspace.repository.js';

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

function requestText(storyteller: ScriptedStoryteller, index: number): string {
  const request = storyteller.requests[index];
  if (request === undefined) {
    assert.fail(`the Storyteller received no request ${String(index)}`);
  }
  return [request.system, ...request.messages.map((m) => m.content)].join('\n');
}

/** Starts an inspected scripted prompt story; the attempt is started but not yet run. */
async function begin(h: Harness, owner: Participant) {
  const count = h.started.length;
  const started = admitted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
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
  assert.deepEqual(await h.runAttempt(attemptId, h.storyteller(steps)), {
    state: 'published',
    passage: 1,
  });
  return { storyId, attemptId };
}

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
): ScriptedStep[] {
  const writes = Object.entries(files).map(([path, text]) =>
    call('write_file', { path, content: text }),
  );
  return [
    tools(
      call('write_file', {
        path: 'passage.md',
        content: 'The lamp gutters.',
      }),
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

/** Every read a participant has on a story, as text. */
async function everythingReadable(
  h: Harness,
  actor: Participant,
  storyId: string,
): Promise<string> {
  const view = await h.play.readStory(actor, storyId);
  const passages = await h.play.listPassages(actor, storyId);
  const reads: unknown[] = [view, passages, await h.play.listStories(actor)];
  if (!isRefusal(view) && view.passage !== null) {
    reads.push(await h.play.readPassage(actor, storyId, view.passage.number));
    const library = await h.play.readLibrary(actor, {
      storyId,
      passage: view.passage.number,
    });
    reads.push(library);
    if (!isRefusal(library)) {
      for (const entry of library.items) {
        reads.push(
          await h.play.readLibraryDocument(actor, {
            storyId,
            passage: view.passage.number,
            documentId: entry.documentId,
          }),
        );
      }
    }
  }
  return JSON.stringify(reads);
}

describe('the workspace', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-70 SP-43 a retry works in the workspace its failed attempt left, and the step has one workspace', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const failing = h.storyteller([
      tools(
        call('write_file', {
          path: 'notes.md',
          content: 'RETRY-MARKER the first draft.',
        }),
      ),
      MODEL_FAILURE,
    ]);
    assert.equal((await h.runAttempt(attemptId, failing)).state, 'failed');
    const failed = admitted(
      await h.play.readStory(owner, storyId),
    ).continuation;
    if (failed?.state !== 'failed') {
      assert.fail('the first attempt is not reported as failed');
    }
    const retried = admitted(
      await h.play.retry(owner, {
        storyId,
        attemptId: failed.retry.attemptId,
        maximum: failed.retry.maximum,
      }),
    );
    const second = h.storyteller([
      tools(call('list_files', {}), call('read_file', { path: 'notes.md' })),
      ...submitting({ text: 'The second draft.' }),
    ]);
    assert.deepEqual(await h.runAttempt(retried.attemptId, second), {
      state: 'published',
      passage: 1,
    });
    assert.ok(requestText(second, 1).includes('RETRY-MARKER the first draft.'));
    const steps = await stepsOf(h, owner, storyId);
    assert.equal(steps.length, 1);
    const step = await firstStep(h, owner, storyId);
    assert.equal(step.attempts.length, 2);
    assert.deepEqual(
      step.workspace
        .filter((file) => file.path === 'notes.md')
        .map((file) => file.revision),
      [1],
    );
  });

  it('SP-74 SP-70 a later step does not see the workspace of an earlier step', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps({ 'scratch.md': 'EARLIER-STEP-MARKER' }, {}),
    );
    const attemptId = await choose(h, owner, storyId, 1);
    const storyteller = h.storyteller([
      tools(call('list_files', {}), call('read_file', { path: 'scratch.md' })),
      ...submitting({ text: 'Later.' }),
    ]);
    assert.equal(
      (await h.runAttempt(attemptId, storyteller)).state,
      'published',
    );
    assert.ok(!requestText(storyteller, 1).includes('EARLIER-STEP-MARKER'));
    assert.ok(!requestText(storyteller, 1).includes('scratch.md'));
  });

  it('SP-71 SP-174 nothing in a workspace appears in any participant read, before or after publication', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const failing = h.storyteller([
      tools(
        call('write_file', {
          path: 'scratch.md',
          content: 'WORKSPACE-MARKER-1',
        }),
      ),
      MODEL_FAILURE,
    ]);
    assert.equal((await h.runAttempt(attemptId, failing)).state, 'failed');
    assert.ok(
      !(await everythingReadable(h, owner, storyId)).includes(
        'WORKSPACE-MARKER-1',
      ),
    );

    const { storyId: other, attemptId: otherAttempt } = await begin(h, owner);
    const storyteller = h.storyteller(
      proposalSteps({ 'scratch.md': 'WORKSPACE-MARKER-2' }, {}),
    );
    assert.equal(
      (await h.runAttempt(otherAttempt, storyteller)).state,
      'published',
    );
    const readable = await everythingReadable(h, owner, other);
    assert.ok(!readable.includes('WORKSPACE-MARKER-2'));
    assert.ok(!readable.includes('scratch.md'));
  });

  it('SP-72 every committed change is an immutable revision, readable as it was at each point', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      tools(call('write_file', { path: 'passage.md', content: 'First.' })),
      tools(call('read_file', { path: 'passage.md' })),
      tools(call('write_file', { path: 'passage.md', content: 'Second.' })),
      tools(call('write_file', { path: 'notes.md', content: 'Notes.' })),
      tools(
        call('submit', {
          passage: { file: 'passage.md' },
          options: [{ label: 'Wait' }, { label: 'Go' }],
          publish: [],
          remove: [],
          atHand: [],
        }),
      ),
    ]);
    assert.equal(
      (await h.runAttempt(attemptId, storyteller)).state,
      'published',
    );
    const step = await firstStep(h, owner, storyId);
    const revisions = (path: string) =>
      step.workspace
        .filter((file) => file.path === path)
        .map((file) => [file.revision, file.text]);
    assert.deepEqual(revisions('passage.md'), [
      [1, 'First.'],
      [2, 'Second.'],
    ]);
    assert.deepEqual(revisions('notes.md'), [[1, 'Notes.']]);
  });

  it('SP-164 a deleted workspace file is gone, its earlier text is not listed again', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner, [
      tools(call('write_file', { path: 'gone.md', content: 'Old.' })),
      tools(call('write_file', { path: 'kept.md', content: 'Kept.' })),
      tools(call('delete', { path: 'gone.md' })),
      ...submitting({}),
    ]);
    const { stepId } = await firstStep(h, owner, storyId);
    const live = await new WorkspaceRepository(h.db).listLive(stepId);
    assert.ok(live.some((file) => file.path === 'kept.md'));
    assert.ok(!live.some((file) => file.path === 'gone.md'));
  });

  it('SP-73 a workspace write that waited while its step published is refused and leaves nothing', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller, { at: 'after_seal' });
    const before = await firstStep(h, owner, storyId);
    const { texts, workspace } = partsOf(h.internals.config);
    const text = await texts.prepareText('Too late.');
    const held = await holdStory(h, storyId);
    // The publication is first in line for the story, the write second.
    const publishing = h.runAttempt(attemptId, storyteller);
    await h.waitUntilBlocked();
    const refused = assert.rejects(
      workspace.commit(
        {
          storyId,
          stepId: before.stepId,
          attemptId,
          effectKey: 'late',
          tool: 'write_file',
          inputDigest: 'd',
        },
        [{ path: 'late.md', text }],
      ),
      { name: 'WorkspaceRefusal', code: 'workspace-closed' },
    );
    await h.waitUntilBlocked(2);
    await held.finish();
    assert.equal((await publishing).state, 'published');
    await refused;
    const after = await firstStep(h, owner, storyId);
    assert.deepEqual(after.workspace, before.workspace);
    assert.deepEqual(
      await h.rows(
        `select 1 from story_tool_call where attempt_id = $1 and effect_key = 'late'`,
        [attemptId],
      ),
      [],
    );
  });

  it("SP-174 no story content appears in logs, notices or another participant's reads", async () => {
    const owner = await h.participant();
    const stranger = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(
      proposalSteps(
        { 'notes.md': 'LOG-MARKER-WORKSPACE' },
        {
          publish: [
            { file: 'notes.md', path: 'world/notes.md', spoiler: false },
          ],
        },
      ),
    );
    assert.equal(
      (await h.runAttempt(attemptId, storyteller)).state,
      'published',
    );
    for (const marker of [
      'LOG-MARKER-WORKSPACE',
      'The lamp gutters.',
      PROMPT,
    ]) {
      assert.ok(
        !h.logs.some((line) => line.includes(marker)),
        `no log line holds ${marker}`,
      );
    }
    assert.ok(
      h.notices.every(
        (notice) => !notice.includes('LOG-MARKER') && !notice.includes('lamp'),
      ),
    );
    assert.ok(h.notices.includes(storyId));
    assert.deepEqual(await h.play.readStory(stranger, storyId), {
      refused: 'not_found',
    });
    assert.deepEqual(await h.play.readPassage(stranger, storyId, 1), {
      refused: 'not_found',
    });
    assert.deepEqual(
      await h.play.readLibrary(stranger, { storyId, passage: 1 }),
      {
        refused: 'not_found',
      },
    );
    assert.deepEqual(await h.play.listPassages(stranger, storyId), {
      refused: 'not_found',
    });
    assert.ok(
      !(await everythingReadable(h, stranger, storyId)).includes('LOG-MARKER'),
    );
  });
});
