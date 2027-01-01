// Specification: the proposal and the publication of a passage
// (SP-61 to SP-63, SP-80 to SP-85).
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

/** Starts a scripted prompt story; the attempt is started but not yet run. */
async function begin(h: Harness, owner: Participant) {
  const count = h.started.length;
  const started = admitted(
    await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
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

  it('SP-96 SP-296 a participant is shown every document published, new and revised', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps(
        { 'a.md': 'What may happen.', 'b.md': 'What is.' },
        {
          publish: [
            { file: 'a.md', path: 'world/a.md' },
            { file: 'b.md', path: 'world/b.md' },
          ],
        },
      ),
    );
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), [
      'world/a.md',
      'world/b.md',
    ]);
    const attemptId = await choose(h, owner, storyId, 1);
    const revising = h.storyteller(
      proposalSteps(
        { 'a.md': 'What may happen, revised.' },
        { publish: [{ file: 'a.md', path: 'world/a.md' }] },
        'Second.',
      ),
    );
    assert.equal((await h.runAttempt(attemptId, revising)).state, 'published');
    const library = admitted(
      await h.play.readLibrary(owner, { storyId, passage: 2 }),
    );
    assert.deepEqual(
      library.items.map((entry) => entry.path),
      ['world/a.md', 'world/b.md'],
    );
    const first = admitted(
      await h.play.readLibrary(owner, { storyId, passage: 1 }),
    );
    assert.notEqual(library.items[0]?.versionId, first.items[0]?.versionId);
    assert.equal(library.items[1]?.versionId, first.items[1]?.versionId);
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

  it('SP-400 SP-401 a passage the Storyteller submits with NUL characters and a long title is published tidy', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner, [
      tools(
        call('submit', {
          passage: { text: 'The \0lamp gutters \u{1F30A}.' },
          title: `\0${'\u6f6e'.repeat(300)}`,
          options: [{ label: 'Wa\0it' }, { label: 'Go' }],
          publish: [],
          remove: [],
          atHand: [],
        }),
      ),
    ]);
    const published = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(published.text, 'The lamp gutters \u{1F30A}.');
    assert.equal(published.title, '\u6f6e'.repeat(200));
    assert.equal(published.options[0]?.label, 'Wait');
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
      sql`select tool as name, state from agent_tool_call where turn_id = ${attemptId} and tool = 'submit'`,
    );
    assert.deepEqual(rows, [{ name: 'submit', state: 'unknown' }]);
  });

  it('SP-81 SP-82 a publication that fails before its commit leaves nothing, and its retry commits everything together', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(
      proposalSteps(
        { 'key.md': 'The brass key.' },
        {
          publish: [{ file: 'key.md', path: 'world/key.md' }],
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

  /** A sealed attempt fenced because its member had lost play capability. */
  async function fencedAttempt() {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const member = await h.addMember(storyId, owner, ['read', 'play']);
    const attemptId = await choose(h, member, storyId, 1);
    const storyteller = h.storyteller(submitting({ text: 'Fenced.' }));
    const sealed = await h.runAttempt(attemptId, storyteller, {
      at: 'after_seal',
    });
    assert.equal(sealed.state, 'interrupted');
    await h.removeMember(storyId, owner, member);
    const end = await h.runAttempt(attemptId, storyteller);
    return { owner, member, storyId, attemptId, storyteller, end };
  }

  it('SP-85 a participant who lost play capability is fenced out of publication', async () => {
    const { owner, storyId, end } = await fencedAttempt();
    assert.deepEqual(end, { state: 'fenced' });
    assert.equal(await passageCount(h, owner, storyId), 1);
  });

  it('SP-85 restoring the capability does not revive a fenced attempt', async () => {
    const { owner, member, storyId, attemptId, storyteller } =
      await fencedAttempt();
    await h.addMember(storyId, owner, ['read', 'play'], member);
    await h.recover({ executionEnded: true });
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'fenced',
    });
    assert.equal(await passageCount(h, owner, storyId), 1);
  });

  it('SP-85 a fenced step reads as cancelled, and a participant who may play retries it as a new attempt', async () => {
    const { owner, storyId, attemptId } = await fencedAttempt();
    const { continuation } = admitted(await h.play.readStory(owner, storyId));
    assert.ok(continuation?.state === 'failed' && continuation.retry);
    assert.equal(continuation.reason, 'cancelled');
    const retried = admitted(
      await h.play.retry(owner, { storyId, ...continuation.retry }),
    );
    assert.notEqual(retried.attemptId, attemptId);
  });

  it('SP-465 SP-85 a sealed passage of an account that closed is not published, also after the account is reopened', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const attemptId = await choose(h, owner, storyId, 1);
    const storyteller = h.storyteller(submitting({ text: 'Closed.' }));
    const sealed = await h.runAttempt(attemptId, storyteller, {
      at: 'after_seal',
    });
    assert.equal(sealed.state, 'interrupted');
    await h.closeAccount(owner);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'fenced',
    });
    await h.reopenAccount(owner);
    await h.recover({ executionEnded: true });
    assert.equal(await passageCount(h, owner, storyId), 1);
    const { continuation } = admitted(await h.play.readStory(owner, storyId));
    assert.ok(continuation?.state === 'failed' && continuation.retry);
    assert.equal(continuation.reason, 'cancelled');
  });

  it('SP-82 duplicate deliveries and competing recovery passes converge on one publication', async () => {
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

const NOTE = 'NOTE-MARKER the keeper may have drowned the bell.';

/** A published story whose Library holds `world/a.md` and `world/note.md`, both at hand. */
async function storyWithLibrary(h: Harness, owner: Participant) {
  const { storyId } = await openStory(
    h,
    owner,
    proposalSteps(
      { 'a.md': 'HARBOUR-MARKER the harbour.', 'note.md': NOTE },
      {
        publish: [
          { file: 'a.md', path: 'world/a.md' },
          { file: 'note.md', path: 'world/note.md' },
        ],
        atHand: ['world/a.md', 'world/note.md'],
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

  it('SP-53 SP-96 a document at hand reaches the next step with its text and is read by the participant', async () => {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const next = h.storyteller(submitting({}));
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    const first = textOf(next, 0);
    assert.ok(first.includes('HARBOUR-MARKER'));
    assert.ok(first.includes(NOTE), 'the note at hand');
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), [
      'world/a.md',
      'world/note.md',
    ]);
    const note = admitted(
      await h.play.readLibraryDocument(owner, {
        storyId,
        passage: 1,
        documentId: await h.documentId(storyId, 'world/note.md'),
      }),
    );
    assert.equal(note.text, NOTE);
  });

  it('SP-54 SP-55 library_list, library_search and library_read give the Storyteller its documents, and passage_read a published passage', async () => {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const next = h.storyteller([
      tools(call('library_list', {})),
      tools(call('library_search', { query: 'drowned' })),
      tools(call('library_read', { path: 'world/note.md' })),
      tools(call('passage_read', { number: 1 })),
      ...submitting({}),
    ]);
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    // Each request ends with the result of the call before it.
    const result = (index: number) =>
      next.requests[index]?.messages.at(-1)?.content ?? '';
    assert.match(result(1), /world\/note\.md/);
    assert.match(result(2), /world\/note\.md/);
    assert.ok(result(3).includes(NOTE));
    const first = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.ok(first.text && result(4).includes(first.text));
  });

  it('SP-54 SP-55 LIB-59 the Storyteller goes on in a document history with the cursor and reads an earlier version by its edition', async () => {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const path = 'world/log.md';
    const texts = Array.from(
      { length: 51 },
      (_, n) => `Entry ${String(n + 1)}.`,
    );
    await h.seedRevisions(owner, storyId, path, texts);
    // The next passage takes the seeded editions into the base of the step after it.
    await h.runAttempt(
      await choose(h, owner, storyId, 1),
      h.storyteller(submitting({})),
    );
    const saved = await h.rows<{ version_id: string; from_edition: number }>(
      `select v.version_id, v.from_edition from story s
         join collection_document_version v on v.collection_id = s.managed_collection_id
        where s.id = $1 and v.path = $2 order by v.from_edition desc`,
      [storyId, path],
    );
    const lastShown = saved[49];
    const oldest = saved[50];
    assert.ok(saved.length === 51 && lastShown && oldest);
    const cursor = String(lastShown.from_edition);
    const next = h.storyteller([
      tools(call('library_history', { path })),
      tools(call('library_history', { path, cursor })),
      tools(call('library_read', { path, fromEdition: oldest.from_edition })),
      ...submitting({}),
    ]);
    await h.runAttempt(await choose(h, owner, storyId, 2), next);
    const result = (index: number) =>
      next.requests[index]?.messages.at(-1)?.content ?? '';
    const editionsIn = (text: string) =>
      [...text.matchAll(/"fromEdition":(\d+)/g)].map((match) =>
        Number(match[1]),
      );

    assert.ok(result(1).includes(`"next":"${cursor}"`), result(1));
    assert.ok(!result(2).includes('"next"'), result(2));
    assert.deepEqual(
      [...editionsIn(result(1)), ...editionsIn(result(2))],
      saved.map((row) => row.from_edition),
    );
    // LIB-59: no answer holds an id that the database made.
    const answers = [result(1), result(2), result(3)].join('\n');
    assert.ok(saved.every((row) => !answers.includes(row.version_id)));
    assert.ok(result(3).includes('"text":"Entry 1."'), result(3));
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
      publish: [{ file, path }],
    });

  const unchanged = () =>
    call('write_file', {
      path: 'c.md',
      content: 'HARBOUR-MARKER the harbour.',
    });

  it('SP-295 an identical copy is refused at another path, naming the document', async () => {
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

describe('a moved or renamed document', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  /** A story whose first passage published each path with the text `<path> text.` */
  async function storyHolding(...paths: readonly string[]) {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps(
        Object.fromEntries(
          paths.map((path, n) => [`${String(n)}.md`, `${path} text.`]),
        ),
        {
          publish: paths.map((path, n) => ({ file: `${String(n)}.md`, path })),
        },
      ),
    );
    return { owner, storyId };
  }

  type Story = Awaited<ReturnType<typeof storyHolding>>;

  async function publish(
    { owner, storyId }: Story,
    passage: number,
    files: Readonly<Record<string, string>>,
    submit: Partial<Proposal>,
  ) {
    const attemptId = await choose(h, owner, storyId, passage);
    const storyteller = h.storyteller(
      proposalSteps(files, submit, `After ${String(passage)}.`),
    );
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: passage + 1,
    });
  }

  /** Each document at the passage, by path: its id and its text. */
  async function libraryAt({ owner, storyId }: Story, passage: number) {
    const { items } = admitted(
      await h.play.readLibrary(owner, { storyId, passage }),
    );
    const documents: Record<string, { id: string; text: string }> = {};
    for (const { documentId, path } of items) {
      const { text } = admitted(
        await h.play.readLibraryDocument(owner, {
          storyId,
          passage,
          documentId,
        }),
      );
      documents[path] = { id: documentId, text };
    }
    return documents;
  }

  /** The path and text of each version the document has up to the passage, sorted by path. */
  async function historyOf(
    { owner, storyId }: Story,
    passage: number,
    documentId: string,
  ) {
    const at = { storyId, passage, documentId };
    const versions = admitted(await h.play.readLibraryHistory(owner, at));
    const read = [];
    for (const { versionId } of versions) {
      const { path, text } = admitted(
        await h.play.readLibraryDocument(owner, { ...at, versionId }),
      );
      read.push(`${path}: ${text}`);
    }
    return read.sort();
  }

  it('SP-342 SP-96 a move with and without a new text keeps the document and every earlier version, each at its path', async () => {
    const story = await storyHolding('people/keeper.md', 'people/smith.md');
    const before = await libraryAt(story, 1);
    const keeper = before['people/keeper.md']?.id ?? '';
    const smith = before['people/smith.md']?.id ?? '';

    await publish(
      story,
      1,
      { 'new.md': 'The smith, revised.' },
      {
        publish: [
          { from: 'people/keeper.md', path: 'dead/keeper.md' },
          {
            file: 'new.md',
            from: 'people/smith.md',
            path: 'people/mason.md',
          },
        ],
        atHand: ['dead/keeper.md'],
      },
    );

    assert.deepEqual(await libraryAt(story, 2), {
      'dead/keeper.md': { id: keeper, text: 'people/keeper.md text.' },
      'people/mason.md': { id: smith, text: 'The smith, revised.' },
    });
    assert.deepEqual(await historyOf(story, 2, keeper), [
      'dead/keeper.md: people/keeper.md text.',
      'people/keeper.md: people/keeper.md text.',
    ]);
    assert.deepEqual(await historyOf(story, 2, smith), [
      'people/mason.md: The smith, revised.',
      'people/smith.md: people/smith.md text.',
    ]);
  });

  it('SP-342 one submission swaps two documents, and the next moves along a chain and puts a new document where one moved away', async () => {
    const story = await storyHolding('a.md', 'b.md');
    const before = await libraryAt(story, 1);
    const a = before['a.md']?.id;
    const b = before['b.md']?.id;

    await publish(
      story,
      1,
      {},
      {
        publish: [
          { from: 'a.md', path: 'b.md' },
          { from: 'b.md', path: 'a.md' },
        ],
      },
    );
    assert.deepEqual(await libraryAt(story, 2), {
      'a.md': { id: b, text: 'b.md text.' },
      'b.md': { id: a, text: 'a.md text.' },
    });

    await publish(
      story,
      2,
      { 'fresh.md': 'A new beginning.' },
      {
        publish: [
          { from: 'b.md', path: 'c.md' },
          { from: 'a.md', path: 'b.md' },
          { file: 'fresh.md', path: 'a.md' },
        ],
      },
    );
    const after = await libraryAt(story, 3);
    assert.deepEqual(after['c.md'], { id: a, text: 'a.md text.' });
    assert.deepEqual(after['b.md'], { id: b, text: 'b.md text.' });
    assert.equal(after['a.md']?.text, 'A new beginning.');
    assert.ok(after['a.md'].id !== a && after['a.md'].id !== b);
  });

  it('SP-82 a proposal sealed before moves existed publishes as it was sealed, a removal and a new document included', async () => {
    const story = await storyHolding('a.md');
    const before = await libraryAt(story, 1);
    const attemptId = await choose(h, story.owner, story.storyId, 1);
    const storyteller = h.storyteller(
      proposalSteps(
        { 'same.md': 'a.md text.' },
        {
          publish: [{ file: 'same.md', path: 'b.md' }],
          remove: ['a.md'],
        },
      ),
    );
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    // The stored form of an earlier program: an entry is its file and path, with a field since gone.
    await h.db.execute(
      sql`update story_attempt set proposal = jsonb_set(proposal, '{publish,0,spoiler}', 'false') where id = ${attemptId}`,
    );

    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 2,
    });

    const after = await libraryAt(story, 2);
    assert.deepEqual(Object.keys(after), ['b.md']);
    assert.notEqual(after['b.md']?.id, before['a.md']?.id);
  });
});

describe('the look of a passage', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  afterAll(async () => {
    await h.cleanup();
  });

  const cave = {
    base: '#18232c',
    second: '#49535c',
    light: '#c79b62',
    direction: 'above',
    spread: 'focused',
    haze: 'faint',
    texture: 'rough',
  };
  const snow = { ...cave, base: '#e8eef2', texture: 'smooth' };
  const red = { tone: 'red', glow: true, symbol: 'combat' };

  /**
   * A sealed attempt whose proposal holds a look, which the Storyteller cannot be told of yet: the
   * form that a later release seals is written into the sealed proposal.
   */
  async function sealWithLook(
    owner: Participant,
    storyId: string,
    after: number,
    asked: object,
  ) {
    const attemptId = await choose(h, owner, storyId, after);
    const storyteller = h.storyteller(submitting({}));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    await h.db.execute(
      sql`update story_attempt set proposal = proposal || ${JSON.stringify(asked)}::jsonb where id = ${attemptId}`,
    );
    return { attemptId, storyteller };
  }

  async function publishWithLook(
    owner: Participant,
    storyId: string,
    after: number,
    asked: object,
  ) {
    const { attemptId, storyteller } = await sealWithLook(
      owner,
      storyId,
      after,
      asked,
    );
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: after + 1,
    });
    return { attemptId, storyteller };
  }

  const read = async (owner: Participant, storyId: string, number: number) =>
    admitted(await h.play.readPassage(owner, storyId, number));

  const storedLooks = async (storyId: string) =>
    await h.rows(
      'select "number", scene, options from story_passage where story_id = $1 order by "number"',
      [storyId],
    );

  it('SP-388 SP-390 a passage that says nothing keeps the scene, neutral ends it, and a new one replaces it', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    await publishWithLook(owner, storyId, 1, { scene: cave });
    await publishWithLook(owner, storyId, 2, {});
    assert.deepEqual(
      admitted(await h.play.readStory(owner, storyId)).passage?.scene,
      cave,
    );
    await publishWithLook(owner, storyId, 3, { scene: 'neutral' });
    await publishWithLook(owner, storyId, 4, { scene: snow });

    const scenes = [];
    for (const number of [1, 2, 3, 4, 5]) {
      scenes.push((await read(owner, storyId, number)).scene);
    }
    assert.deepEqual(scenes, [undefined, cave, cave, undefined, snow]);
  });

  it('SP-386 SP-390 a style stands in its option and comes back with every read of it', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    await publishWithLook(owner, storyId, 1, {
      options: [{ label: 'Draw', style: red }, { label: 'Listen' }],
    });
    const styles = [red, undefined];
    const view = admitted(await h.play.readStory(owner, storyId));
    const listed = admitted(await h.play.listPassages(owner, storyId)).items[0];
    for (const options of [
      view.passage?.options,
      (await read(owner, storyId, 2)).options,
      listed?.options,
    ]) {
      assert.deepEqual(
        options?.map((option) => option.style),
        styles,
      );
    }
  });

  it('SP-391 a passage from before is neutral and plain, and so is a stored value that nobody knows', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const before = await read(owner, storyId, 1);
    assert.equal(before.scene, undefined);
    assert.ok(before.options.every((option) => !('style' in option)));

    // What a newer version might have stored; the guard of a living story is stepped around.
    await h.exec(
      'alter table story_passage disable trigger story_passage_guard_words',
    );
    try {
      await h.exec(
        `update story_passage
           set scene = '{"format": 2, "sky": "#000000"}',
               options = '[{"label": "Draw", "style": {"tone": "gold"}}, {"label": "Go"}]'
         where story_id = $1`,
        [storyId],
      );
    } finally {
      await h.exec(
        'alter table story_passage enable trigger story_passage_guard_words',
      );
    }
    const unknown = await read(owner, storyId, 1);
    assert.equal(unknown.scene, undefined);
    assert.deepEqual(
      unknown.options.map((option) => [option.label, option.style]),
      [
        ['Draw', undefined],
        ['Go', undefined],
      ],
    );
    assert.equal(unknown.text, before.text);
  });

  it('SP-389 a publication that fails after any write leaves no look, and a repeated one changes none', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const { attemptId, storyteller } = await sealWithLook(owner, storyId, 1, {
      scene: cave,
    });
    assert.equal(
      (
        await h.runAttempt(attemptId, storyteller, {
          at: 'before_publish_commit',
        })
      ).state,
      'interrupted',
    );
    assert.equal((await storedLooks(storyId)).length, 1);

    const published = { state: 'published', passage: 2 };
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), published);
    const looks = await storedLooks(storyId);
    assert.deepEqual(looks[1]?.scene, { format: 1, ...cave });
    await h.recover();
    await h.runAttempt(attemptId, storyteller);
    assert.deepEqual(await storedLooks(storyId), looks);
  });

  const offersOf = (storyId: string) =>
    h.rows(
      `select passage_number, "number", place, shape, title, description, prompt
         from story_illustration_offer where story_id = $1
        order by passage_number, "number"`,
      [storyId],
    );
  const gate = { place: 1, shape: 'square', title: 'Gate', prompt: 'A gate.' };
  const storedGate = {
    number: 1,
    place: 1,
    shape: 'square',
    title: 'Gate',
    description: 'Gate',
    prompt: 'A gate.',
  };

  it('SP-419 a publication that fails after any write leaves no offer, and a repeated one changes none', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const { attemptId, storyteller } = await sealWithLook(owner, storyId, 1, {
      pictures: [gate, { title: 'Nothing to draw' }],
    });

    const interrupted = await h.runAttempt(attemptId, storyteller, {
      at: 'before_publish_commit',
    });
    assert.equal(interrupted.state, 'interrupted');
    assert.deepEqual(await offersOf(storyId), []);

    const published = { state: 'published', passage: 2 };
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), published);
    const offers = await offersOf(storyId);
    assert.deepEqual(offers, [{ passage_number: 2, ...storedGate }]);
    await h.recover();
    await h.runAttempt(attemptId, storyteller);
    assert.deepEqual(await offersOf(storyId), offers);
  });

  it('SP-426 a sealed proposal of a neighbouring release is published, with pictures and without, an ending too', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    await publishWithLook(owner, storyId, 1, {});
    await publishWithLook(owner, storyId, 2, {
      options: [],
      ends: true,
      pictures: [{ ...storedGate, mood: 'calm' }],
    });

    assert.deepEqual(await offersOf(storyId), [
      { passage_number: 3, ...storedGate },
    ]);
  });

  it.todo(
    'SP-427 the calls of the Workflows and what imageJobOrder and attemptToolCall return are the same',
  );

  const endings = (storyId: string) =>
    h.rows<{ number: number; ends: boolean }>(
      'select "number", ends from story_passage where story_id = $1 order by "number"',
      [storyId],
    );

  it('SP-434 SP-441 a sealed ending and its passage are published together or not at all', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    // As a Worker of the next release would seal it: this one writes no ending.
    const { attemptId, storyteller } = await sealWithLook(owner, storyId, 1, {
      options: [],
      ends: true,
    });

    const interrupted = await h.runAttempt(attemptId, storyteller, {
      at: 'before_publish_commit',
    });
    const before = await endings(storyId);
    const published = await h.runAttempt(attemptId, storyteller);

    assert.equal(interrupted.state, 'interrupted');
    assert.deepEqual(before, [{ number: 1, ends: false }]);
    assert.deepEqual(published, { state: 'published', passage: 2 });
    assert.deepEqual(await endings(storyId), [
      { number: 1, ends: false },
      { number: 2, ends: true },
    ]);
  });

  it('SP-434 SP-161 the database refuses the application to change whether a passage ends its story', async () => {
    const { storyId } = await openStory(h, await h.participant());

    const change = h.db.execute(
      sql`
        UPDATE story_passage
        SET
          ends = TRUE
        WHERE
          story_id = ${storyId}
      `,
    );

    // 42501: the login has no right to write the column.
    await assert.rejects(
      change,
      ({ cause }: { readonly cause: { readonly code: string } }) =>
        cause.code === '42501',
    );
  });

  it('SP-435 the database refuses a passage that ends its story and offers options', async () => {
    const { storyId } = await openStory(h, await h.participant());

    const change = h.exec(
      'update story_passage set ends = true where story_id = $1',
      [storyId],
    );

    await assert.rejects(change, /story_passage_ends_check/);
  });
});
