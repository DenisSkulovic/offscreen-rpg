// Specification: development inspection, SP-140 to SP-143, and the best-effort preview,
// SP-181 and SP-182 (VERIFICATION.md, Integration).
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
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { InspectionService } from '../../src/watching/inspection/inspection.service.js';
import { isRefusal, type Inspection, type Result } from '../fixtures/target.js';

/** Everything the service offers; the compiler refuses a member that is missing here. */
const OFFERED: Record<keyof InspectionService, 'a read' | 'news it is told'> = {
  events: 'a read',
  listChanges: 'a read',
  listSteps: 'a read',
  preview: 'a read',
  announce: 'news it is told',
  announceAll: 'news it is told',
  receivePreviews: 'news it is told',
};

const PROMPT = 'A harbor town where the bells ring backwards.';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

function inspectionOf(h: Harness, developer: Participant): Inspection {
  const inspection = h.inspection(developer);
  assert.ok(inspection !== null, 'no inspection in this deployment');
  return inspection;
}

/** Starts a story that opts into inspection and returns it with its opening attempt, not yet run. */
async function inspectedOpening(
  h: Harness,
  owner: Participant,
  inspect = true,
) {
  const started = granted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: PROMPT,
      ...(inspect ? { inspect: true as const } : {}),
    }),
  );
  const attemptId = h.started.at(-1);
  assert.ok(attemptId !== undefined, 'no attempt was started');
  return { storyId: started.storyId, attemptId };
}

describe('development inspection', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-140 SP-146 shows an opted-in story’s steps with attempts, calls, tool calls and workspace revisions, audited as granted', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner);
    const steps = [
      tools(
        call('write_file', { path: 'passage.md', content: 'First draft.' }),
      ),
      // The workspace refuses to overwrite a file the turn has not read (AGT-60).
      tools(
        call('read_file', { path: 'passage.md' }),
        call('write_file', { path: 'passage.md', content: 'Second draft.' }),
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
    assert.deepEqual(await h.runAttempt(attemptId, h.storyteller(steps)), {
      state: 'published',
      passage: 1,
    });

    const audits = (await h.audits()).length;
    const listed = granted(
      await inspectionOf(h, owner).listSteps(owner, storyId),
    );
    assert.deepEqual((await h.audits()).slice(audits), [
      { developer: owner.userId, storyId, granted: true },
    ]);

    assert.equal(listed.length, 1);
    const [step] = listed;
    assert.ok(step !== undefined);
    // SP-146: beside the profile the step says only whether the story has its own text.
    assert.deepEqual(Object.keys(step.configuration).sort(), [
      'ownStorytellerPrompt',
      'profile',
      'revision',
    ]);
    assert.equal(
      Reflect.get(step.configuration, 'ownStorytellerPrompt'),
      false,
    );
    assert.deepEqual(
      step.attempts.map((a) => a.attemptId),
      [attemptId],
    );
    const [attempt] = step.attempts;
    assert.ok(attempt !== undefined);
    assert.equal(attempt.calls.length, 3);
    assert.ok(
      attempt.calls[0]?.input.includes(PROMPT),
      'the first model input is not shown',
    );
    assert.ok(attempt.calls.every((c) => c.output !== null));
    assert.deepEqual(
      attempt.toolCalls.map((t) => [t.name, t.state]),
      [
        ['write_file', 'applied'],
        ['read_file', 'applied'],
        ['write_file', 'applied'],
        ['submit', 'applied'],
      ],
    );
    const drafts = step.workspace.filter((f) => f.path === 'passage.md');
    assert.deepEqual(
      drafts.map((f) => f.text),
      ['First draft.', 'Second draft.'],
    );
    assert.ok((drafts[1]?.revision ?? 0) > (drafts[0]?.revision ?? 0));
  });

  it('SP-163 SP-140 SP-92 tool calls keep the order they were recorded in when the clock stepped back between them', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner);
    const end = await h.runAttempt(
      attemptId,
      h.storyteller([
        tools(call('library_list', {})),
        tools(call('write_file', { path: 'a.md', content: 'A draft.' })),
        tools(call('read_file', { path: 'a.md' })),
        ...submitting({}),
      ]),
      { at: 'before_send', call: 4 },
    );
    assert.equal(end.state, 'interrupted');
    // Each later call as a machine would stamp it whose clock steps back a second between calls.
    await h.db.execute(sql`
      update story_tool_call set created_at = timestamptz '2026-06-01 12:00:00Z' - case tool
        when 'library_list' then interval '0' when 'write_file' then interval '1 second'
        else interval '2 seconds' end
       where attempt_id = ${attemptId}`);

    const [step] = granted(
      await inspectionOf(h, owner).listSteps(owner, storyId),
    );
    assert.deepEqual(
      step?.attempts[0]?.toolCalls.map(({ name }) => name),
      ['library_list', 'write_file', 'read_file'],
    );
    const view = granted(await h.play.readStory(owner, storyId));
    assert.deepEqual(view.continuation, {
      state: 'writing',
      activity: 'reading',
    });
  });

  it('SP-146 says that a story has its own storyteller prompt, and never its text', async () => {
    const owner = await h.participant();
    const profile = await h.profile(owner);
    const started = granted(
      await h.play.start(owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
        prompt: PROMPT,
        profile: { id: profile.id, revision: profile.revision },
        storytellerPrompt: 'Speak like a pirate.',
        inspect: true,
      }),
    );
    const listed = granted(
      await inspectionOf(h, owner).listSteps(owner, started.storyId),
    );
    const [step] = listed;
    assert.ok(step !== undefined);
    assert.equal(Reflect.get(step.configuration, 'ownStorytellerPrompt'), true);
    assert.doesNotMatch(JSON.stringify(listed), /pirate/);
  });

  it('SP-140 shows what each attempt publishes and what it spent', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner);
    const steps = [
      tools(
        call('write_file', { path: 'passage.md', content: 'Lamps.' }),
        call('write_file', { path: 'draft.md', content: 'The lamp ledger.' }),
      ),
      tools(
        call('submit', {
          passage: { file: 'passage.md' },
          options: [{ label: 'Wait' }, { label: 'Go' }],
          publish: [
            { file: 'draft.md', path: 'notes/ledger.md', spoiler: false },
          ],
          remove: [],
          atHand: [],
        }),
      ),
    ];
    await h.runAttempt(attemptId, h.storyteller(steps));

    const listed = granted(
      await inspectionOf(h, owner).listSteps(owner, storyId),
    );
    const attempt = listed[0]?.attempts[0];
    assert.ok(attempt !== undefined);
    assert.deepEqual(
      attempt.published.map((d) => d.path),
      ['notes/ledger.md'],
    );
    assert.match(attempt.expense, /^\d+$/);
    assert.equal(attempt.expense, (await h.operationOf(attemptId))?.charged);
  });
  it(
    'SP-140 the differences between workspace revisions (needs target: InspectionStep.workspace entries carrying their difference from the previous revision, or a diff method)',
    { todo: true },
  );

  it('SP-140 SP-141 shows nothing, audited as denied, when the developer is not allowlisted, the story did not opt in or the developer cannot read it', async () => {
    const owner = await h.participant();
    const optedIn = await inspectedOpening(h, owner);
    const plain = await inspectedOpening(h, owner, false);
    const listed = await h.participant();
    const notAllowlisted = await h.addMember(optedIn.storyId, owner, ['read']);
    const notOptedIn = await h.addMember(plain.storyId, owner, ['read']);
    const outsider = await h.participant();

    const cases = [
      {
        name: 'not allowlisted',
        developer: notAllowlisted,
        storyId: optedIn.storyId,
        read: () =>
          inspectionOf(h, listed).listSteps(notAllowlisted, optedIn.storyId),
      },
      {
        name: 'not opted in',
        developer: notOptedIn,
        storyId: plain.storyId,
        read: () =>
          inspectionOf(h, notOptedIn).listSteps(notOptedIn, plain.storyId),
      },
      {
        name: 'no read access',
        developer: outsider,
        storyId: optedIn.storyId,
        read: () =>
          inspectionOf(h, outsider).listSteps(outsider, optedIn.storyId),
      },
    ];
    const answers: unknown[] = [];
    for (const denied of cases) {
      const audits = (await h.audits()).length;
      const answer = await denied.read();
      assert.deepEqual(answer, { refused: 'not_found' }, denied.name);
      answers.push(answer);
      assert.deepEqual(
        (await h.audits()).slice(audits),
        [
          {
            developer: denied.developer.userId,
            storyId: denied.storyId,
            granted: false,
          },
        ],
        denied.name,
      );
    }
    // The three denials do not reveal which condition failed.
    assert.deepEqual(answers[1], answers[0]);
    assert.deepEqual(answers[2], answers[0]);
  });

  it('SP-141 refuses the developer after read access is removed, on the next read', async () => {
    const owner = await h.participant();
    const { storyId } = await inspectedOpening(h, owner);
    const developer = await h.addMember(storyId, owner, ['read']);
    const inspection = inspectionOf(h, developer);
    granted(await inspection.listSteps(developer, storyId));

    await h.removeMember(storyId, owner, developer);
    const audits = (await h.audits()).length;
    assert.deepEqual(await inspection.listSteps(developer, storyId), {
      refused: 'not_found',
    });
    assert.deepEqual((await h.audits()).slice(audits), [
      { developer: developer.userId, storyId, granted: false },
    ]);
  });
});

// Recovery looks at every unfinished attempt of the deployment, so this one runs alone.
describe('a developer who inspects', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-143 grants the developer no starting, retrying, spending, publication, recovery or cancellation', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const developer = await h.addMember(storyId, owner, ['read']);
    const inspection = inspectionOf(h, developer);
    const { constructor: _service, ...offered } =
      Object.getOwnPropertyDescriptors(InspectionService.prototype);
    assert.deepEqual(
      Object.keys(offered)
        .filter((name) => name in OFFERED)
        .sort(),
      Object.keys(OFFERED).sort(),
    );

    const view = granted(await h.play.readStory(owner, storyId));
    assert.ok(view.continuation?.state === 'failed');
    const retry = view.continuation.retry;
    granted(await inspection.listSteps(developer, storyId));
    const started = h.started.length;
    const operation = await h.operationOf(attemptId);

    assert.deepEqual(
      await h.play.retry(developer, {
        storyId,
        attemptId: retry.attemptId,
        maximum: retry.maximum,
      }),
      { refused: 'not_found' },
    );
    await h.recover({ executionEnded: true });

    assert.equal(h.started.length, started);
    assert.deepEqual(await h.operationOf(attemptId), operation);
    assert.deepEqual(granted(await h.play.readStory(owner, storyId)), view);
  });
});

describe('the preview of model output', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-181 SP-143 a lost preview never blocks or changes the paid work', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner);
    const controller = new AbortController();
    granted(
      await inspectionOf(h, owner).preview(owner, attemptId, controller.signal),
    );
    controller.abort();

    const end = await h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: 'Bells.' })),
    );

    assert.deepEqual(end, { state: 'published', passage: 1 });
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
    assert.equal(
      granted(await h.play.readStory(owner, storyId)).passage?.text,
      'Bells.',
    );
  });

  it('SP-204 once the story is erased, neither an open preview nor a new one gives any of its words', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner);
    const inspection = inspectionOf(h, owner);
    const { signal } = new AbortController();
    const open = granted(await inspection.preview(owner, attemptId, signal));
    const offered = h.previewed.length;

    await h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: 'Bells.' })),
      {
        at: 'after_answer',
        call: 1,
        run: () => h.play.eraseStory(storyId),
      },
    );

    assert.ok(h.previewed.length > offered, 'the model wrote nothing');
    const audits = (await h.audits()).length;
    assert.equal((await open[Symbol.asyncIterator]().next()).done, true);
    assert.deepEqual(await inspection.preview(owner, attemptId, signal), {
      refused: 'not_found',
    });
    assert.deepEqual((await h.audits()).slice(audits), [
      { developer: owner.userId, storyId, granted: false },
      { developer: owner.userId, storyId, granted: false },
    ]);
  });

  it('SP-141 SP-181 refuses a preview of a story that did not opt in, audited as denied', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner, false);
    const audits = (await h.audits()).length;
    const answer = await inspectionOf(h, owner).preview(
      owner,
      attemptId,
      new AbortController().signal,
    );
    assert.deepEqual(answer, { refused: 'not_found' });
    assert.deepEqual((await h.audits()).slice(audits), [
      { developer: owner.userId, storyId, granted: false },
    ]);
  });
});

for (const [sink, options] of [
  ['SP-181 preview', { previewFails: true }],
  ['SP-182 attempt report', { attemptReportFails: true }],
] as const) {
  describe(`a failing ${sink} sink`, () => {
    let h: Harness;
    before(async () => {
      h = await provision({ deployment: 'development', ...options });
    });
    after(async () => {
      await h.cleanup();
    });

    it('SP-181 SP-182 a failing sink never changes an attempt’s result', async () => {
      const owner = await h.participant();
      const { storyId, attemptId } = await inspectedOpening(h, owner);
      await inspectionOf(h, owner).preview(
        owner,
        attemptId,
        new AbortController().signal,
      );

      const end = await h.runAttempt(
        attemptId,
        h.storyteller(submitting({ text: 'Fog.' })),
      );

      assert.deepEqual(end, { state: 'published', passage: 1 });
      assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
      assert.equal(
        granted(await h.play.readStory(owner, storyId)).passage?.text,
        'Fog.',
      );
    });
  });
}

describe('an audit that fails', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development', auditFails: true });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-141 withholds the disclosure and never affects the story', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await inspectedOpening(h, owner);
    await h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: 'Quiet.' })),
    );
    const view = granted(await h.play.readStory(owner, storyId));

    const answer = await inspectionOf(h, owner).listSteps(owner, storyId);

    assert.ok(isRefusal(answer), 'a disclosure was returned without its audit');
    assert.deepEqual(granted(await h.play.readStory(owner, storyId)), view);
    const maximum = await h.maximumFor(owner, storyId);
    granted(
      await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
    );
  });
});

describe('the release deployment', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'release', modes: ['live'] });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-142 has no inspection, and refuses an opt-in at start as inspection_unavailable with nothing created', async () => {
    const owner = await h.participant();
    assert.equal(h.inspection(owner), null);

    const answer = await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'live',
      maximum: h.policy.opening.live.cap,
      prompt: PROMPT,
      inspect: true,
    });

    assert.deepEqual(answer, { refused: 'inspection_unavailable' });
    assert.deepEqual((await h.storiesOf(owner)).items, []);
    assert.equal(h.started.length, 0);
  });
});
