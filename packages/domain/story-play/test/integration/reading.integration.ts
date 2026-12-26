// Specification: reading a story, SP-89 to SP-99 (VERIFICATION.md, Integration).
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
import {
  isRefusal,
  type LibraryEntry,
  type Mode,
  type Result,
  type StoryView,
} from '../fixtures/target.js';
import { snapshot } from '../fixtures/stored-data.js';

let h: Harness;
beforeAll(async () => {
  h = await provision({ modes: ['live', 'scripted'] });
});
afterAll(async () => {
  await h.cleanup();
});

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

async function viewOf(actor: Participant, storyId: string): Promise<StoryView> {
  return granted(await h.play.readStory(actor, storyId));
}

/** Starts a Story Prompt story and returns it with its opening attempt, not yet run. */
async function begin(owner: Participant, mode: Mode = 'scripted') {
  const started = granted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode,
      maximum: h.policy.opening[mode].cap,
      prompt: 'A lighthouse keeper hears a knock.',
    }),
  );
  return { storyId: started.storyId, attemptId: lastAttempt() };
}

/** Chooses an option of the passage with the maximum the story view shows. */
async function choose(
  actor: Participant,
  storyId: string,
  passage: number,
  option = 0,
) {
  const maximum = await h.maximumFor(actor, storyId);
  const chosen = granted(
    await h.play.choose(actor, { storyId, passage, option, maximum }),
  );
  return { stepId: chosen.stepId, attemptId: lastAttempt() };
}

/** Chooses option 0 of `passage` and runs the step to publication of the next passage. */
async function advance(
  owner: Participant,
  storyId: string,
  passage: number,
  steps: readonly ScriptedStep[] = submitting({
    text: `Passage ${String(passage + 1)}.`,
  }),
) {
  const { attemptId } = await choose(owner, storyId, passage);
  const end = await h.runAttempt(attemptId, h.storyteller(steps));
  assert.deepEqual(end, { state: 'published', passage: passage + 1 });
}

/** A step that publishes documents with its passage. `spoiler` unset leaves the default class. */
function publishing(
  text: string,
  documents: readonly { path: string; text: string; spoiler?: boolean }[],
  remove: readonly string[] = [],
): ScriptedStep[] {
  return [
    tools(
      call('write_file', { path: 'passage.md', content: text }),
      ...documents.map((d, i) =>
        call('write_file', {
          path: `draft/${String(i)}.md`,
          content: d.text,
        }),
      ),
    ),
    tools(
      call('submit', {
        passage: { file: 'passage.md' },
        options: [{ label: 'Wait' }, { label: 'Go' }],
        publish: documents.map((d, i) => ({
          file: `draft/${String(i)}.md`,
          path: d.path,
          ...(d.spoiler === undefined ? {} : { spoiler: d.spoiler }),
        })),
        remove,
        atHand: [],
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

function entryAt(entries: readonly LibraryEntry[], path: string): LibraryEntry {
  const entry = entries.find((e) => e.path === path);
  assert.ok(entry !== undefined, `${path} is not listed`);
  return entry;
}

describe('the Storyteller activity', () => {
  it('SP-90 SP-92 a second workspace write shows revising, from the recorded calls of the attempt', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const { attemptId } = await choose(owner, storyId, 1);
    const end = await h.runAttempt(
      attemptId,
      h.storyteller([
        tools(call('write_file', { path: 'a.md', content: 'A draft.' })),
        tools(call('write_file', { path: 'b.md', content: 'Another.' })),
        ...submitting({}),
      ]),
      { at: 'before_send', call: 3 },
    );
    assert.equal(end.state, 'interrupted');
    const view = await viewOf(owner, storyId);
    assert.deepEqual(view.continuation, {
      state: 'writing',
      activity: 'revising',
    });
  });
});

describe('what the next step needs', () => {
  it('SP-37 SP-91 a live step in progress in another account refuses no live step', async () => {
    const owner = await h.participant();
    const other = await h.participant();
    const { storyId } = await h.startedStory(owner, 1, 'live');
    const busy = await h.startedStory(other, 1, 'live');
    const { attemptId } = await choose(other, busy.storyId, 1);
    await h.runAttempt(attemptId, h.storyteller(submitting({})), {
      at: 'after_send',
      call: 1,
    });
    assert.deepEqual((await viewOf(owner, storyId)).next, {
      maximum: h.policy.continuation.live.cap,
    });
    await choose(owner, storyId, 1);
  });
});

describe('reading passages', () => {
  it('SP-94 lists the passages newest first, and from a cursor only the older ones', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 3);
    const numbersFrom = async (before?: string) => {
      const page = granted(await h.play.listPassages(owner, storyId, before));
      assert.equal(page.next, undefined);
      for (const item of page.items) {
        assert.ok(item.preview.length > 0);
        assert.ok(!Number.isNaN(Date.parse(item.publishedAt)));
      }
      return page.items.map((p) => p.number);
    };
    assert.deepEqual(await numbersFrom(), [3, 2, 1]);
    assert.deepEqual(await numbersFrom('3'), [2, 1]);
    assert.deepEqual(await numbersFrom('1'), []);
  });

  it('SP-95 SP-161 SP-162 reads an earlier passage exactly as at publication, with the option now chosen', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const atPublication = granted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(atPublication.chosen, undefined);
    await advance(owner, storyId, 1);
    await advance(owner, storyId, 2);

    const now = granted(await h.play.readPassage(owner, storyId, 1));
    assert.deepEqual(now, { ...atPublication, chosen: 0 });
  });
});

describe('reading the Library as of a passage', () => {
  it('SP-96 SP-162 lists only the ordinary documents live at that passage and reads exact versions', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const ordinary = {
      path: 'notes/ordinary.md',
      text: 'Version one.',
      spoiler: false,
    };
    const secret = { path: 'notes/secret.md', text: 'The keeper is the heir.' };
    await advance(owner, storyId, 1, publishing('Two.', [ordinary, secret]));
    await advance(
      owner,
      storyId,
      2,
      publishing('Three.', [
        { path: ordinary.path, text: 'Version two.', spoiler: false },
        { path: 'notes/later.md', text: 'Later.', spoiler: false },
      ]),
    );

    const at1 = await libraryAt(owner, storyId, 1);
    const at2 = await libraryAt(owner, storyId, 2);
    const at3 = await libraryAt(owner, storyId, 3);
    const paths = (entries: readonly LibraryEntry[]) =>
      entries.map((e) => e.path).sort();

    assert.ok(!paths(at1).includes(ordinary.path));
    assert.ok(paths(at2).includes(ordinary.path));
    assert.ok(!paths(at2).includes(secret.path));
    assert.ok(!paths(at2).includes('notes/later.md'));
    // The spoiler-sensitive document is neither listed nor counted at any passage.
    assert.deepEqual(paths(at3), [...paths(at2), 'notes/later.md'].sort());
    for (const entry of [...at1, ...at2, ...at3]) {
      assert.ok(
        !entry.path.startsWith('draft/') && entry.path !== 'passage.md',
        'a workspace path is listed',
      );
    }

    const ordinary2 = entryAt(at2, ordinary.path);
    const ordinary3 = entryAt(at3, ordinary.path);
    assert.notEqual(ordinary3.versionId, ordinary2.versionId);
    assert.equal(ordinary3.documentId, ordinary2.documentId);

    const id = ordinary2.documentId;
    assert.equal(
      granted(
        await h.play.readLibraryDocument(owner, {
          storyId,
          passage: 2,
          documentId: id,
        }),
      ).text,
      'Version one.',
    );
    assert.equal(
      granted(
        await h.play.readLibraryDocument(owner, {
          storyId,
          passage: 3,
          documentId: id,
        }),
      ).text,
      'Version two.',
    );
    assert.equal(
      granted(
        await h.play.readLibraryDocument(owner, {
          storyId,
          passage: 3,
          documentId: id,
          versionId: ordinary2.versionId,
        }),
      ).text,
      'Version one.',
    );
    // History stops at the passage: a later version and a later document are not there.
    assert.deepEqual(
      await h.play.readLibraryDocument(owner, {
        storyId,
        passage: 2,
        documentId: id,
        versionId: ordinary3.versionId,
      }),
      {
        refused: 'not_found',
      },
    );
    const later = entryAt(at3, 'notes/later.md');
    assert.deepEqual(
      await h.play.readLibraryDocument(owner, {
        storyId,
        passage: 2,
        documentId: later.documentId,
      }),
      {
        refused: 'not_found',
      },
    );
  });
  it('SP-96 a spoiler-sensitive document version cannot be read by its id', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    await advance(
      owner,
      storyId,
      1,
      publishing('Two.', [
        { path: 'notes/secret.md', text: 'The keeper is the heir.' },
      ]),
    );
    const id = await h.documentId(storyId, 'notes/secret.md');
    for (const passage of [1, 2]) {
      assert.deepEqual(
        await h.play.readLibraryDocument(owner, {
          storyId,
          passage,
          documentId: id,
        }),
        {
          refused: 'not_found',
        },
      );
      assert.deepEqual(
        await h.play.readLibraryHistory(owner, {
          storyId,
          passage,
          documentId: id,
        }),
        {
          refused: 'not_found',
        },
      );
    }
  });

  it('SP-303 a document removed at a later edition is still withheld at an earlier passage', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const secret = { path: 'notes/secret.md', text: 'The keeper is the heir.' };
    await advance(owner, storyId, 1, publishing('Two.', [secret]));
    await advance(owner, storyId, 2, publishing('Three.', [], [secret.path]));

    const at2 = await libraryAt(owner, storyId, 2);
    assert.ok(!at2.some((e) => e.path === secret.path));
  });

  it('SP-96 a listing page never ends at, or counts, a withheld document', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const documents = Array.from({ length: 52 }, (_, i) => ({
      path: `shelf/d${String(i).padStart(2, '0')}.md`,
      text: `Document ${String(i)}.`,
      spoiler: i === 49,
    }));
    await h.seedLibrary(owner, storyId, documents);
    await advance(owner, storyId, 1, publishing('Two.', []));

    const first = granted(
      await h.play.readLibrary(owner, { storyId, passage: 2 }),
    );
    assert.equal(first.items.length, 50);
    assert.equal(first.next, first.items.at(-1)?.documentId);
    const all = await libraryAt(owner, storyId, 2);
    assert.deepEqual(
      all.map((e) => e.path),
      documents.filter((d) => !d.spoiler).map((d) => d.path),
    );
  });

  it('SP-306 SP-305 reads on past a long path, and refuses every cursor of no listed document alike', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    // The longest path a document may have ends the first page; a withheld document follows it.
    const long = `shelf/d049-${'夜'.repeat(304)}/a.md`;
    const documents = Array.from({ length: 103 }, (_, i) => ({
      path: i === 49 ? long : `shelf/d${String(i).padStart(3, '0')}.md`,
      text: `Document ${String(i)}.`,
      spoiler: i === 50,
    }));
    await h.seedLibrary(owner, storyId, documents);
    await advance(owner, storyId, 1, publishing('Two.', []));
    const read = (passage: number, cursor?: string) =>
      h.play.readLibrary(owner, {
        storyId,
        passage,
        ...(cursor === undefined ? {} : { cursor }),
      });

    const first = granted(await read(2));
    const last = first.items.at(-1);
    assert.ok(last !== undefined && first.next !== undefined);
    assert.equal(last.path, long);
    assert.equal(long.length, 320);
    assert.equal(first.next, last.documentId);
    const all = await libraryAt(owner, storyId, 2);
    assert.deepEqual(
      all.map((e) => e.path),
      documents.filter((d) => !d.spoiler).map((d) => d.path),
    );

    const withheld = documents[50]?.path;
    assert.ok(withheld !== undefined);
    const other = await h.startedStory(owner, 1);
    await h.seedLibrary(owner, other.storyId, [
      { path: 'theirs.md', text: 'Another story.', spoiler: false },
    ]);
    for (const [passage, cursor] of [
      [2, last.path],
      [2, randomUUID()],
      [2, await h.documentId(storyId, withheld)],
      [2, await h.documentId(other.storyId, 'theirs.md')],
      // Seeded after the first passage, so not there yet.
      [1, first.next],
    ] as const) {
      assert.deepEqual(
        await read(passage, cursor),
        { refused: 'invalid_request' },
        cursor,
      );
    }
  });

  it('SP-96 reads a document’s version history up to the passage, oldest first', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const path = 'notes/ledger.md';
    await advance(
      owner,
      storyId,
      1,
      publishing('Two.', [{ path, text: 'One.', spoiler: false }]),
    );
    await advance(
      owner,
      storyId,
      2,
      publishing('Three.', [{ path, text: 'Two.', spoiler: false }]),
    );
    const id = entryAt(await libraryAt(owner, storyId, 2), path).documentId;

    const at3 = granted(
      await h.play.readLibraryHistory(owner, {
        storyId,
        passage: 3,
        documentId: id,
      }),
    );
    assert.deepEqual(
      at3.map((v) => v.passage),
      [2, 3],
    );
    assert.notEqual(at3[1]?.versionId, at3[0]?.versionId);
    const at2 = granted(
      await h.play.readLibraryHistory(owner, {
        storyId,
        passage: 2,
        documentId: id,
      }),
    );
    assert.deepEqual(at2, at3.slice(0, 1));
  });
});

describe('the story list', () => {
  it('SP-97 shows being started, opening failed and playable stories, and none of another actor', async () => {
    const owner = await h.participant();
    const other = await h.participant();
    const writing = await begin(owner);
    const failed = await begin(owner);
    await h.runAttempt(failed.attemptId, h.storyteller([MODEL_FAILURE]));
    const playable = await h.startedStory(owner, 1);
    const foreign = await h.startedStory(other, 1);

    const listed = new Map<string, string>();
    const retries = new Map<string, unknown>();
    let cursor: string | undefined;
    do {
      const page = granted(await h.play.listStories(owner, cursor));
      for (const item of page.items) {
        listed.set(item.storyId, item.state);
        retries.set(item.storyId, item.retry);
      }
      cursor = page.next;
    } while (cursor !== undefined);

    assert.equal(listed.get(writing.storyId), 'being_started');
    assert.equal(listed.get(failed.storyId), 'opening_failed');
    assert.notEqual(retries.get(failed.storyId), undefined);
    assert.equal(retries.get(playable.storyId), undefined);
    assert.equal(listed.get(playable.storyId), 'playable');
    assert.equal(listed.has(foreign.storyId), false);
    const theirs = granted(await h.play.listStories(other));
    assert.deepEqual(
      theirs.items.map((s) => s.storyId),
      [foreign.storyId],
    );
  });
});

describe('the story list and retries', () => {
  it('SP-97 SP-233 an opening that was retried is listed by its latest attempt, with the name of its profile', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(owner);
    const listed = async () => {
      const { items } = granted(await h.play.listStories(owner));
      assert.deepEqual(
        items.map((item) => [item.storyId, item.profileName]),
        [[storyId, 'The Novelist']],
      );
      return items[0];
    };
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const first = await listed();
    assert.equal(first?.retry?.attemptId, attemptId);

    granted(await h.play.retry(owner, { storyId, ...first.retry }));
    const again = lastAttempt();
    assert.notEqual(again, attemptId);
    assert.equal((await listed())?.state, 'being_started');

    await h.runAttempt(again, h.storyteller([MODEL_FAILURE]));
    assert.equal((await listed())?.retry?.attemptId, again);
  });
});

describe('the story list pages', () => {
  it('SP-308 lists newest membership first and refuses a malformed cursor', async () => {
    const owner = await h.participant();
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      ids.push((await h.startedStory(owner, 1)).storyId);
    }
    const listed: string[] = [];
    let cursor: string | undefined;
    do {
      const page = granted(granted(await h.play.listStories(owner, cursor)));
      listed.push(...page.items.map((item) => item.storyId));
      cursor = page.next;
    } while (cursor !== undefined);
    assert.deepEqual(listed, ids.toReversed());
    assert.deepEqual(await h.play.listStories(owner, 'not-a-cursor'), {
      refused: 'invalid_request',
    });
  });
});

describe('reads change nothing and authorize first', () => {
  async function readEverything(
    actor: Participant,
    storyId: string,
  ): Promise<unknown[]> {
    return [
      await h.play.readStory(actor, storyId),
      await h.play.listStories(actor),
      await h.play.listPassages(actor, storyId),
      await h.play.readPassage(actor, storyId, 1),
      await h.play.readLibrary(actor, { storyId, passage: 1 }),
      await h.play.readStart(actor, randomUUID()),
    ];
  }

  it('SP-98 leaves every stored row, the Usage records and the started attempts unchanged', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const { attemptId } = await choose(owner, storyId, 1);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const before = await snapshot(h);
    const startedBefore = h.started.length;
    const noticesBefore = h.notices.length;
    const operationBefore = await h.operationOf(attemptId);

    await readEverything(owner, storyId);
    await readEverything(owner, storyId);

    assert.deepEqual(await snapshot(h), before);
    assert.equal(h.started.length, startedBefore);
    assert.equal(h.notices.length, noticesBefore);
    assert.deepEqual(await h.operationOf(attemptId), operationBefore);
  });

  it('SP-99 answers a foreign, a removed and a missing story as not found on every read', async () => {
    const owner = await h.participant();
    const stranger = await h.participant();
    const { storyId } = await h.startedStory(owner, 2);
    const missing = randomUUID();
    const member = await h.addMember(storyId, owner, ['read']);
    assert.equal(isRefusal(await h.play.readStory(member, storyId)), false);
    await h.removeMember(storyId, owner, member);

    for (const actor of [stranger, member]) {
      for (const id of [storyId, missing]) {
        const reads = [
          await h.play.readStory(actor, id),
          await h.play.listPassages(actor, id),
          await h.play.readPassage(actor, id, 1),
          await h.play.readLibrary(actor, { storyId: id, passage: 1 }),
          await h.play.readLibraryDocument(actor, {
            storyId: id,
            passage: 1,
            documentId: randomUUID(),
          }),
        ];
        for (const read of reads) {
          assert.deepEqual(read, { refused: 'not_found' });
        }
      }
    }
    const listed = await h.storiesOf(stranger);
    assert.equal(
      listed.items.some((s) => s.storyId === storyId),
      false,
    );
  });

  it('SP-99 SP-18 answers another actor’s client key as not found', async () => {
    const owner = await h.participant();
    const stranger = await h.participant();
    const clientKey = randomUUID();
    granted(
      await h.play.start(owner, {
        clientKey,
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
        prompt: 'A key.',
      }),
    );
    assert.deepEqual(await h.play.readStart(stranger, clientKey), {
      state: 'not_found',
    });
    assert.notEqual(
      (await h.play.readStart(owner, clientKey)).state,
      'not_found',
    );
  });
});
