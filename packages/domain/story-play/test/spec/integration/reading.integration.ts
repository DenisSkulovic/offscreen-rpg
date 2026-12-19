// Specification: reading a story, SP-89 to SP-99 (VERIFICATION.md, Integration).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  call,
  MODEL_FAILURE,
  provision,
  submitting,
  tools,
  UNKNOWN_OUTCOME,
  type Harness,
  type Participant,
  type ScriptedStep,
} from '../harness.js';
import {
  isRefusal,
  type Activity,
  type LibraryEntry,
  type Mode,
  type Result,
  type StoryView,
} from '../target.js';
import { snapshot } from './stored-data.js';

let h: Harness;
before(async () => {
  h = await provision({ modes: ['live', 'scripted'] });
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
      source: { kind: 'prompt', prompt: 'A lighthouse keeper hears a knock.' },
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

describe('the story view before passage 1', () => {
  it('SP-89 SP-90 shows no passage and the opening step being written', async () => {
    const owner = await h.participant();
    const { storyId } = await begin(owner);
    const view = await viewOf(owner, storyId);
    assert.equal(view.passage, null);
    assert.deepEqual(view.continuation, {
      state: 'writing',
      activity: 'orienting',
    });
  });

  it('SP-89 SP-90 shows a failed opening with its reason and the retry that may be taken', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(owner);
    const end = await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    assert.equal(end.state, 'failed');
    const view = await viewOf(owner, storyId);
    assert.equal(view.passage, null);
    assert.ok(view.continuation?.state === 'failed');
    assert.equal(view.continuation.reason, 'model_failure');
    assert.match(view.continuation.retry.maximum, /^\d+$/);
    assert.notEqual(view.continuation.retry.attemptId, '');
  });

  it('SP-89 SP-90 shows a held opening as held, with the charge uncertain', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(owner);
    const end = await h.runAttempt(attemptId, h.storyteller([UNKNOWN_OUTCOME]));
    assert.equal(end.state, 'held');
    const view = await viewOf(owner, storyId);
    assert.equal(view.passage, null);
    assert.deepEqual(view.continuation, { state: 'held' });
  });

  it('SP-89 SP-90 shows passage 1 in full and no continuation once it is published', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(owner);
    const options = [
      { label: 'Open the door', risk: 'The storm may follow' },
      { label: 'Stay' },
    ];
    const end = await h.runAttempt(
      attemptId,
      h.storyteller(
        submitting({
          title: 'The knock',
          text: 'Someone knocks twice.',
          options,
        }),
      ),
    );
    assert.deepEqual(end, { state: 'published', passage: 1 });
    const view = await viewOf(owner, storyId);
    assert.equal(view.continuation, null);
    assert.equal(view.passage?.number, 1);
    assert.equal(view.passage.title, 'The knock');
    assert.equal(view.passage.text, 'Someone knocks twice.');
    assert.deepEqual(view.passage.options, options);
  });
});

describe('the Storyteller activity', () => {
  const research = tools(call('library_search', { query: 'lamp' }));
  const reading = tools(call('passage_read', { number: 1 }));
  const draft = tools(
    call('write_file', { path: 'passage.md', content: 'A first draft.' }),
  );
  // The workspace refuses to overwrite a file the attempt has not read since writing it.
  const reread = tools(call('read_file', { path: 'passage.md' }));
  const redraft = tools(
    call('write_file', { path: 'passage.md', content: 'A better draft.' }),
  );
  const cases: readonly {
    name: string;
    done: readonly ScriptedStep[];
    activity: Activity;
  }[] = [
    { name: 'no call yet shows orienting', done: [], activity: 'orienting' },
    {
      name: 'a search shows researching',
      done: [research],
      activity: 'researching',
    },
    { name: 'a read shows reading', done: [reading], activity: 'reading' },
    {
      name: 'the first workspace write shows drafting',
      done: [draft],
      activity: 'drafting',
    },
    {
      name: 'a later workspace write shows revising',
      done: [draft, reread, redraft],
      activity: 'revising',
    },
  ];
  for (const { name, done, activity } of cases) {
    it(`SP-90 SP-92 ${name}, from the records of the calls that happened`, async () => {
      const owner = await h.participant();
      const { storyId } = await h.startedStory(owner, 1);
      const { attemptId } = await choose(owner, storyId, 1);
      // The attempt stops before sending the call after the ones that are done.
      const end = await h.runAttempt(
        attemptId,
        h.storyteller([...done, ...submitting({})]),
        {
          at: 'before_send',
          call: done.length + 1,
        },
      );
      assert.equal(end.state, 'interrupted');
      const view = await viewOf(owner, storyId);
      assert.deepEqual(view.continuation, { state: 'writing', activity });
    });
  }
});

describe('what the next step needs', () => {
  it('SP-91 carries the maximum of the next step, equal to the policy cap', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const view = await viewOf(owner, storyId);
    assert.equal(view.next?.maximum, await h.maximumFor(owner, storyId));
    assert.equal(view.next.maximum, h.policy.continuation.scripted.cap);
    assert.equal(view.next.blocked, undefined);
  });

  it('SP-91 reports live writing not held as the reason the next step would be refused', async () => {
    const owner = await h.participant({ liveWriting: true });
    const { storyId } = await h.startedStory(owner, 1, 'live');
    await owner.setLiveWriting(false);
    const view = await viewOf(owner, storyId);
    assert.equal(view.next?.blocked, 'live_writing_unavailable');
  });

  it('SP-91 reports writer_busy while another account holds a live attempt', async () => {
    const owner = await h.participant({ liveWriting: true });
    const other = await h.participant({ liveWriting: true });
    const { storyId } = await h.startedStory(owner, 1, 'live');
    const held = await h.startedStory(other, 1, 'live');
    const { attemptId } = await choose(other, held.storyId, 1);
    await h.runAttempt(attemptId, h.storyteller([UNKNOWN_OUTCOME]));
    assert.equal((await viewOf(owner, storyId)).next?.blocked, 'writer_busy');
    // Settle the held call and let recovery fail the attempt, so the writer is free for the tests after.
    await h.deliverEvidence(attemptId, 1, 'settled');
    await h.recover({ executionEnded: true });
    assert.notEqual(
      (await viewOf(owner, storyId)).next?.blocked,
      'writer_busy',
    );
  });

  it('SP-91 reports daily steps used up with the time the day ends', async () => {
    const owner = await h.participant({ liveWriting: true });
    const { storyId } = await h.startedStory(owner, 1, 'live');
    await owner.useUpDailySteps();
    const view = await viewOf(owner, storyId);
    const blocked = view.next?.blocked;
    assert.ok(typeof blocked === 'object');
    assert.equal(blocked.code, 'daily_steps_used_up');
    assert.ok(Date.parse(blocked.until) > h.clock.now().getTime());
  });
});

describe('a failed dependency read in the story view', () => {
  it('SP-91 fails the view instead of showing no reason when Entitlements cannot be read', async () => {
    const owner = await h.participant({ liveWriting: true });
    const { storyId } = await h.startedStory(owner, 1, 'live');
    const restore = await h.failEntitlements();
    try {
      await assert.rejects(h.play.readStory(owner, storyId));
    } finally {
      await restore();
    }
  });
});

describe('pending work never replaces the latest passage', () => {
  const cases: readonly {
    state: string;
    run: (attemptId: string) => Promise<unknown>;
  }[] = [
    {
      state: 'writing',
      run: (attemptId) =>
        h.runAttempt(attemptId, h.storyteller(submitting({})), {
          at: 'before_send',
          call: 1,
        }),
    },
    {
      state: 'failed',
      run: (attemptId) =>
        h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE])),
    },
    {
      state: 'held',
      run: (attemptId) =>
        h.runAttempt(attemptId, h.storyteller([UNKNOWN_OUTCOME])),
    },
  ];
  for (const { state, run } of cases) {
    it(`SP-93 keeps passage 1 in every read while the step is ${state}`, async () => {
      const owner = await h.participant();
      const { storyId } = await h.startedStory(owner, 1);
      const published = granted(await h.play.readPassage(owner, storyId, 1));
      const { attemptId } = await choose(owner, storyId, 1);
      await run(attemptId);

      const view = await viewOf(owner, storyId);
      assert.equal(view.continuation?.state, state);
      assert.equal(view.passage?.number, 1);
      assert.deepEqual(granted(await h.play.readPassage(owner, storyId, 1)), {
        ...published,
        chosen: 0,
      });
      assert.deepEqual(
        granted(await h.play.listPassages(owner, storyId)).items.map(
          (p) => p.number,
        ),
        [1],
      );
      assert.deepEqual(await h.play.readPassage(owner, storyId, 2), {
        refused: 'not_found',
      });
    });
  }
});

describe('reading passages', () => {
  it('SP-94 reads 45 passages newest first in pages, each page giving a cursor for older ones', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 45);
    const pages: number[][] = [];
    let before: string | undefined;
    do {
      const page = granted(await h.play.listPassages(owner, storyId, before));
      assert.ok(page.items.length > 0, 'a page has items');
      for (const item of page.items) {
        assert.ok(item.preview.length > 0);
        assert.ok(!Number.isNaN(Date.parse(item.publishedAt)));
      }
      pages.push(page.items.map((p) => p.number));
      before = page.next;
    } while (before !== undefined);
    assert.ok(pages.length > 1, '45 passages do not fit one page');
    assert.deepEqual(
      pages.flat(),
      Array.from({ length: 45 }, (_, i) => 45 - i),
    );
  });

  it('SP-95 reads passage 3 after 10 more passages exactly as at publication, with the option now chosen', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 3);
    const atPublication = granted(await h.play.readPassage(owner, storyId, 3));
    assert.equal(atPublication.chosen, undefined);
    for (let passage = 3; passage < 13; passage += 1) {
      await advance(owner, storyId, passage);
    }

    const now = granted(await h.play.readPassage(owner, storyId, 3));
    assert.deepEqual(now, { ...atPublication, chosen: 0 });
    assert.equal(now.provenance, 'storyteller');
    assert.equal(now.edition, atPublication.edition);
    assert.equal(now.publishedAt, atPublication.publishedAt);
  });
});

describe('reading the Library as of a passage', () => {
  it('SP-96 lists only the ordinary documents live at that passage and reads exact versions', async () => {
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
  it('SP-96 a document removed at a later edition is still withheld at an earlier passage', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const secret = { path: 'notes/secret.md', text: 'The keeper is the heir.' };
    await advance(owner, storyId, 1, publishing('Two.', [secret]));
    await advance(owner, storyId, 2, publishing('Three.', [], [secret.path]));

    const at2 = await libraryAt(owner, storyId, 2);
    assert.ok(!at2.some((e) => e.path === secret.path));
  });

  it('SP-96 a publication past 5,000 spoiler-sensitive documents over the Library lifetime is an invalid proposal', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const batch = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        path: `vault/d${String(from + i)}.md`,
        text: `Secret ${String(from + i)}.`,
      }));
    // The Library already holds 5,000 spoiler-sensitive documents; publishing them through
    // attempts would exceed the per-step work limits, which this case does not test.
    await h.seedLibrary(owner, storyId, batch(0, 5000));
    // The 5,001st spoiler-sensitive document is refused (SP-62) each time it is proposed, so the
    // work runs out after a refused submission: an invalid proposal (SP-46) that writes nothing.
    const { attemptId } = await choose(owner, storyId, 1);
    const [writes, submit] = publishing('More.', batch(5000, 1));
    assert.ok(writes !== undefined && submit !== undefined);
    const limit = h.policy.continuation.scripted.steps;
    const stubborn = h.storyteller([
      writes,
      ...Array.from({ length: limit + 2 }, () => submit),
    ]);
    assert.deepEqual(await h.runAttempt(attemptId, stubborn), {
      state: 'failed',
      reason: 'invalid_proposal',
    });
    const view = await viewOf(owner, storyId);
    assert.equal(view.passage?.number, 1, 'no passage was published');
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
    assert.notEqual(first.next, 'shelf/d49.md');
    assert.equal(first.next, first.items.at(-1)?.path);
    const all = await libraryAt(owner, storyId, 2);
    assert.deepEqual(
      all.map((e) => e.path),
      documents.filter((d) => !d.spoiler).map((d) => d.path),
    );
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
    const held = await begin(owner);
    await h.runAttempt(held.attemptId, h.storyteller([UNKNOWN_OUTCOME]));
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
    assert.equal(listed.get(held.storyId), 'being_started');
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

describe('the story list names the profile', () => {
  it('SP-97 names the profile that writes a started story', async () => {
    const owner = await h.participant();
    const started = await h.startedStory(owner, 1);
    const page = granted(await h.play.listStories(owner));
    const item = page.items.find((i) => i.storyId === started.storyId);
    assert.equal(typeof item?.profileName, 'string');
    assert.notEqual(item?.profileName, '');
  });
});

describe('the story list pages', () => {
  it('SP-97 lists newest membership first and refuses a malformed cursor', async () => {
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
      refused: 'invalid_input',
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
        source: { kind: 'prompt', prompt: 'A key.' },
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
