// Specification: the proposal and the publication of a passage
// (SP-61 to SP-63, SP-80 to SP-85, SP-170, SP-171, SP-175).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import { sql } from 'drizzle-orm';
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
  type ScriptedStoryteller,
} from '../fixtures/harness.js';
import { isRefusal, type Proposal, type Result } from '../fixtures/target.js';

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

/** Starts a scripted prompt story; the attempt is started but not yet run. */
async function begin(h: Harness, owner: Participant) {
  const count = h.started.length;
  const started = admitted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: PROMPT,
    }),
  );
  return { storyId: started.storyId, attemptId: attemptStartedSince(h, count) };
}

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
  actor: Participant,
  storyId: string,
  passage: number,
  option = 0,
) {
  const count = h.started.length;
  admitted(
    await h.play.choose(actor, {
      storyId,
      passage,
      option,
      maximum: await h.maximumFor(actor, storyId),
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
    submission(submit),
  ];
}

function submission(submit: Partial<Proposal>): ScriptedStep {
  return tools(
    call('submit', {
      passage: { file: 'passage.md' },
      options: [{ label: 'Wait' }, { label: 'Go' }],
      publish: [],
      remove: [],
      atHand: [],
      ...submit,
    }),
  );
}

async function passageCount(
  h: Harness,
  actor: Participant,
  storyId: string,
): Promise<number> {
  return admitted(await h.play.listPassages(actor, storyId)).items.length;
}

async function libraryPaths(
  h: Harness,
  actor: Participant,
  storyId: string,
  passage: number,
) {
  return admitted(
    await h.play.readLibrary(actor, { storyId, passage }),
  ).items.map((entry) => entry.path);
}

describe('publication', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-63 a new document is spoiler-sensitive unless classified ordinary, and a revised one keeps its class', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps(
        { 'a.md': 'Secret.', 'b.md': 'Ordinary.' },
        {
          publish: [
            { file: 'a.md', path: 'world/a.md' },
            { file: 'b.md', path: 'world/b.md', spoiler: false },
          ],
        },
      ),
    );
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), ['world/b.md']);
    const attemptId = await choose(h, owner, storyId, 1);
    const revising = h.storyteller(
      proposalSteps(
        { 'a.md': 'Secret, revised.', 'b.md': 'Ordinary, revised.' },
        {
          publish: [
            { file: 'a.md', path: 'world/a.md', spoiler: false },
            { file: 'b.md', path: 'world/b.md' },
          ],
        },
        'Second.',
      ),
    );
    assert.equal((await h.runAttempt(attemptId, revising)).state, 'published');
    const library = admitted(
      await h.play.readLibrary(owner, { storyId, passage: 2 }),
    );
    assert.deepEqual(
      library.items.map((entry) => entry.path),
      ['world/b.md'],
    );
    const first = admitted(
      await h.play.readLibrary(owner, { storyId, passage: 1 }),
    );
    assert.notEqual(library.items[0]?.versionId, first.items[0]?.versionId);
  });

  it('SP-96 a Library that has had 4,999 spoiler-sensitive documents takes one more and not two, whatever else it or another Library holds', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const other = await openStory(h, owner);
    // Documents of the past: classed, and in no edition any more.
    const classed = (story: string, amount: number, kind: string) =>
      h.exec(
        `with library as (select managed_collection_id as id from story where id = $1),
              had as (insert into collection_document (id, collection_id)
                      select gen_random_uuid(), library.id from library, generate_series(1, $2)
                      returning id, collection_id)
         insert into story_document_class (library_id, document_id, class)
         select collection_id, id, $3 from had`,
        [story, amount, kind],
      );
    await classed(storyId, 4_999, 'spoiler_sensitive');
    await classed(storyId, 1, 'ordinary');
    await classed(other.storyId, 1, 'spoiler_sensitive');
    const two = proposalSteps(
      { 'a.md': 'The first secret.', 'b.md': 'The second secret.' },
      {
        publish: [
          { file: 'a.md', path: 'world/a.md' },
          { file: 'b.md', path: 'world/b.md' },
        ],
      },
    );
    const storyteller = h.storyteller([
      ...two,
      submission({ publish: [{ file: 'a.md', path: 'world/a.md' }] }),
    ]);
    const end = await h.runAttempt(
      await choose(h, owner, storyId, 1),
      storyteller,
    );
    assert.match(textOf(storyteller, 2), /spoiler-limit/);
    assert.deepEqual(end, { state: 'published', passage: 2 });
  });

  it('SP-80 SP-82 a sealed attempt whose operation is not clear is an error that publishes nothing, and publishes once it is, without being regenerated', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Cleared later.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    const hold = await h.holdClearance(attemptId);
    await assert.rejects(h.recover({ executionEnded: true }));
    assert.equal(await passageCount(h, owner, storyId), 0);
    assert.equal(
      admitted(await h.play.readStory(owner, storyId)).passage,
      null,
    );
    await hold.release();
    await h.recover({ executionEnded: true });
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'Cleared later.',
    );
    assert.equal(storyteller.requests.length, 2, 'nothing was regenerated');
    assert.deepEqual(storyteller.sends, [1, 1]);
  });

  it('SP-82 SP-57 a sealed attempt is published once, without another model call, when the acknowledgement of its seal is lost', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Sealed once.' }));
    assert.deepEqual(
      await h.runAttempt(attemptId, storyteller, { at: 'seal_unacknowledged' }),
      { state: 'published', passage: 1 },
    );
    await h.recover({ executionEnded: true });
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'Sealed once.',
    );
    assert.equal(await passageCount(h, owner, storyId), 1);
    assert.deepEqual(storyteller.sends, [1, 1]);
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
    const { rows } = await h.db.execute(
      sql`select tool as name, state from story_tool_call where attempt_id = ${attemptId} and tool = 'submit'`,
    );
    assert.deepEqual(rows, [{ name: 'submit', state: 'unknown' }]);
  });

  it('SP-81 SP-171 SP-175 a publication that fails before its commit leaves nothing, and its retry commits everything together', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(
      proposalSteps(
        { 'key.md': 'The brass key.' },
        {
          publish: [{ file: 'key.md', path: 'world/key.md', spoiler: false }],
          atHand: ['world/key.md'],
        },
      ),
    );
    assert.equal(
      (
        await h.runAttempt(attemptId, storyteller, {
          at: 'before_publish_commit',
        })
      ).state,
      'interrupted',
    );
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(view.passage, null);
    assert.equal(await passageCount(h, owner, storyId), 0);
    assert.deepEqual(await h.play.readLibrary(owner, { storyId, passage: 1 }), {
      refused: 'not_found',
    });

    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    const after = admitted(await h.play.readStory(owner, storyId));
    assert.equal(after.passage?.number, 1);
    assert.equal(after.continuation, null);
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), [
      'world/key.md',
    ]);
    const next = h.storyteller(submitting({}));
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    assert.ok(
      [
        next.requests[0]?.system ?? '',
        ...(next.requests[0]?.messages.map((m) => m.content) ?? []),
      ]
        .join('\n')
        .includes('The brass key.'),
      'the document at hand was published with the passage',
    );
  });

  it('SP-85 SP-171 a participant who lost play capability is fenced out of publication, and restoring it does not revive the attempt', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const member = await h.addMember(storyId, owner, ['read', 'play']);
    const attemptId = await choose(h, member, storyId, 1);
    const storyteller = h.storyteller(submitting({ text: 'Fenced.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    await h.removeMember(storyId, owner, member);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'fenced',
    });
    assert.equal(await passageCount(h, owner, storyId), 1);
    await h.addMember(storyId, owner, ['read', 'play'], member);
    await h.recover({ executionEnded: true });
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'fenced',
    });
    assert.equal(await passageCount(h, owner, storyId), 1);
    assert.deepEqual(await h.play.readPassage(owner, storyId, 2), {
      refused: 'not_found',
    });
    const shown = admitted(await h.play.readStory(member, storyId));
    assert.ok(shown.continuation?.state === 'failed');
    assert.equal(shown.continuation.reason, 'cancelled');
    const retried = await h.play.retry(member, {
      storyId,
      attemptId: shown.continuation.retry.attemptId,
      maximum: shown.continuation.retry.maximum,
    });
    assert.ok(!isRefusal(retried));
    assert.notEqual(retried.attemptId, attemptId);
  });

  it('SP-82 SP-170 SP-175 duplicate deliveries and competing recovery passes converge on one publication', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Converged.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    await Promise.all([
      h.recover({ executionEnded: true }),
      h.recover({ executionEnded: true }),
    ]);
    const ends = await Promise.all([
      h.runAttempt(attemptId, storyteller),
      h.runAttempt(attemptId, storyteller),
    ]);
    assert.deepEqual(ends, [
      { state: 'published', passage: 1 },
      { state: 'published', passage: 1 },
    ]);
    assert.equal(await passageCount(h, owner, storyId), 1);
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'Converged.',
    );
    assert.deepEqual(storyteller.sends, [1, 1]);
  });
});

/** Every word one model request carried: the instructions, the task and the tool results. */
function textOf(storyteller: ScriptedStoryteller, index: number): string {
  const request = storyteller.requests[index];
  assert.ok(request, `no request ${String(index)}`);
  return [request.system, ...request.messages.map((m) => m.content)].join('\n');
}

const SECRET = 'SPOILER-MARKER the keeper drowned the bell.';

/** A published story whose Library holds `world/a.md` and `world/secret.md`, both at hand. */
async function storyWithLibrary(h: Harness, owner: Participant) {
  const { storyId } = await openStory(
    h,
    owner,
    proposalSteps(
      { 'a.md': 'ORDINARY-MARKER the harbour.', 'secret.md': SECRET },
      {
        publish: [
          { file: 'a.md', path: 'world/a.md', spoiler: false },
          // The default classification: spoiler-sensitive (SP-63).
          { file: 'secret.md', path: 'world/secret.md' },
        ],
        atHand: ['world/a.md', 'world/secret.md'],
      },
    ),
  );
  return storyId;
}

describe("the Storyteller's own Library", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-53 SP-96 a spoiler-sensitive document at hand reaches the next step with its text and stays hidden from the participant', async () => {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const next = h.storyteller(submitting({}));
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    const first = textOf(next, 0);
    assert.ok(first.includes('ORDINARY-MARKER'));
    assert.ok(first.includes(SECRET), 'the spoiler-sensitive document at hand');
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), ['world/a.md']);
    const [hidden] = await h.rows<{ document_id: string }>(
      `select c.document_id from story_document_class c
         join collection_document_version v
           on v.document_id = c.document_id and v.collection_id = c.library_id
          join story s on s.managed_collection_id = c.library_id
        where s.id = $1 and v.path = 'world/secret.md' and c.class = 'spoiler_sensitive'`,
      [storyId],
    );
    assert.ok(hidden);
    assert.deepEqual(
      await h.play.readLibraryDocument(owner, {
        storyId,
        passage: 1,
        documentId: hidden.document_id,
      }),
      { refused: 'not_found' },
    );
  });

  it('SP-54 SP-55 library_list, library_search and library_read give the Storyteller its spoiler-sensitive documents, and passage_read a published passage', async () => {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const next = h.storyteller([
      tools(call('library_list', {})),
      tools(call('library_search', { query: 'drowned' })),
      tools(call('library_read', { path: 'world/secret.md' })),
      tools(call('passage_read', { number: 1 })),
      ...submitting({}),
    ]);
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    // Each request ends with the result of the call before it.
    const result = (index: number) =>
      next.requests[index]?.messages.at(-1)?.content ?? '';
    assert.match(result(1), /world\/secret\.md/);
    assert.match(result(2), /world\/secret\.md/);
    assert.ok(result(3).includes(SECRET));
    const first = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.ok(first.text && result(4).includes(first.text));
  });
});

describe("the size of the Storyteller's work", () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  async function run(
    steps: readonly ScriptedStep[],
    fault?: Parameters<Harness['runAttempt']>[2],
  ) {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(steps);
    let end = await h.runAttempt(attemptId, storyteller, fault);
    if (end.state === 'interrupted') {
      end = await h.runAttempt(attemptId, storyteller);
    }
    return { end, storyteller, owner, storyId };
  }

  it('SP-230 the Storyteller is told how many calls a step may propose', async () => {
    const { storyteller } = await run(submitting({}));
    assert.match(textOf(storyteller, 0), /"callsPerStep":16/);
  });
});

describe('documents already in the Library are not published again', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  async function second(steps: readonly ScriptedStep[]) {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const storyteller = h.storyteller(steps);
    const end = await h.runAttempt(
      await choose(h, owner, storyId, 1),
      storyteller,
    );
    return { end, storyteller, owner, storyId };
  }
  const copy = (file: string, path: string) =>
    submission({
      passage: { text: 'Fog.' },
      publish: [{ file, path, spoiler: false }],
    });

  const unchanged = () =>
    call('write_file', {
      path: 'c.md',
      content: 'ORDINARY-MARKER the harbour.',
    });

  it('SP-62 an identical copy is refused at another path, naming the document', async () => {
    const { end, storyteller } = await second([
      tools(unchanged()),
      copy('c.md', 'other/copy.md'),
      submission({ passage: { text: 'Fog.' } }),
    ]);
    assert.match(
      textOf(storyteller, 2),
      /identical to the Library document world\/a\.md/,
    );
    assert.deepEqual(end, { state: 'published', passage: 2 });
  });
});
