// Specification: a story's words outside Story Play's own tables go with it (SP-479, SP-480).
// A full story is made through the public commands, every text of it carrying a word of its own,
// and after the erasure every table is searched for each of them.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { createStoryServices } from '@offscreen/stories';
import {
  provision,
  settingUp,
  submitting,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { snapshot, tablesContaining } from '../fixtures/stored-data.js';
import { holdStory } from '../fixtures/story-lock.js';
import { isRefusal, type Result } from '../fixtures/target.js';

let h: Harness;
beforeAll(async () => {
  h = await provision({ illustrations: true });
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

function marker(name: string): string {
  return `${name}${randomUUID().replaceAll('-', '')}`;
}

function lastAttempt(): string {
  const id = h.started.at(-1);
  assert.ok(id !== undefined, 'no attempt was started');
  return id;
}

/** A reference Library of `owner`, whose title, paths and document hold words of their own. */
async function atlas(owner: Participant) {
  const words = { atlas: marker('atlas'), lore: marker('lore') };
  const library = await h.referenceLibrary(owner, words.atlas);
  await library.publish('world/lore.md', words.lore);
  return { libraryId: library.libraryId, words };
}

/** A story as far as its first setup, which waits for its writer. */
async function setUp(owner: Participant, references: readonly string[] = []) {
  const words = {
    prompt: marker('prompt'),
    storyteller: marker('storyteller'),
    setupPath: marker('setuppath'),
    setupText: marker('setuptext'),
  };
  const { id, revision } = await h.novelist();
  const { storyId } = granted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      prompt: words.prompt,
      profile: { id, revision },
      storytellerPrompt: words.storyteller,
      references,
      inspect: true,
    }),
  );
  const path = `world/${words.setupPath}.md`;
  assert.deepEqual(
    await h.runAttempt(
      lastAttempt(),
      h.storyteller(settingUp({ [path]: words.setupText }, [path])),
    ),
    { state: 'published', setup: 1 },
  );
  return { storyId, words, path };
}

/** A story with a renamed title, a written passage, and a picture asked for. */
async function fullStory(
  owner: Participant,
  references: readonly string[] = [],
) {
  const { storyId, words: setup } = await setUp(owner, references);
  const words = {
    ...setup,
    title: marker('renamed'),
    passage: marker('passage'),
    option: marker('option'),
    path: marker('path'),
    document: marker('document'),
    scratch: marker('scratch'),
    picture: marker('picture'),
  };
  granted(await h.play.beginStory(owner, { storyId, setup: 1, revision: 1 }));
  const path = `people/${words.path}.md`;
  const scratch = `notes/${words.scratch}.md`;
  const storyteller = h.storyteller([
    {
      kind: 'tools',
      calls: [
        {
          name: 'write_file',
          input: { path, content: words.document },
        },
        {
          name: 'write_file',
          input: { path: scratch, content: words.scratch },
        },
      ],
    },
    ...submitting({
      text: words.passage,
      options: [{ label: words.option }, { label: 'Go' }],
      publish: [{ file: path, path }],
      atHand: [path],
    }),
  ]);
  assert.deepEqual(await h.runAttempt(lastAttempt(), storyteller), {
    state: 'published',
    passage: 1,
  });
  const renamed = await createStoryServices().naming.rename(
    h.db,
    { userId: owner.userId },
    {
      storyId,
      title: words.title,
      replaces: granted(await h.play.readStory(owner, storyId)).title,
    },
  );
  assert.equal(renamed.kind, 'renamed');
  await h.exec(
    `insert into story_illustration_offer (story_id, passage_number, number, place, shape, title, description, prompt)
     values ($1, 1, 1, 0, 'square', $2, $2, $2)`,
    [storyId, words.picture],
  );
  granted(
    await h.play.requestPicture(owner, {
      storyId,
      passage: 1,
      offer: 1,
      lastAttempt: null,
    }),
  );
  return { storyId, words };
}

/** Which of the words some table still holds, as `kind in table`. */
async function findWords(
  words: Readonly<Record<string, string>>,
): Promise<string[]> {
  const found: string[] = [];
  for (const [kind, word] of Object.entries(words)) {
    const tables = await tablesContaining(h, word);
    found.push(...tables.map((table) => `${kind} in ${table}`));
  }
  return found;
}

/** Every row of one story, of its Library and of a reference Library, whole. */
async function rowsOf(storyId: string, referenceId: string) {
  const ofStory = [
    'story_configuration',
    'story_configuration_reference',
    'story_passage',
    'story_setup',
    'story_step',
    'story_workspace_revision',
  ].map((table) => `select r::text as row from ${table} r where story_id = $1`);
  const ofLibraries = [
    'collection_edition',
    'collection_document',
    'collection_document_version',
    'collection_search_text',
  ].map(
    (table) =>
      `select r::text from ${table} r where collection_id in
         ($2, (select managed_collection_id from story where id = $1))`,
  );
  return await h.rows(
    `${[...ofStory, ...ofLibraries].join(' union all ')} order by 1`,
    [storyId, referenceId],
  );
}

describe('erasing a story with a Library, references, a setup and pictures', () => {
  it('SP-479 leaves no word of the story in any table, and its reference Library as it was; erasing again succeeds', async () => {
    const [owner, other] = [await h.participant(), await h.participant()];
    const reference = await atlas(owner);
    const { storyId, words } = await fullStory(owner, [reference.libraryId]);
    const neighbour = await fullStory(owner, [reference.libraryId]);
    const reader = await h.addMember(storyId, owner, ['read']);
    const planted = await findWords(words);
    for (const kind of Object.keys(words)) {
      assert.ok(
        planted.some((found) => found.startsWith(`${kind} in `)),
        `no row holds the ${kind} before the erasure`,
      );
    }
    const others = { ...reference.words, ...neighbour.words };
    const kept = await findWords(others);
    const theirs = await rowsOf(neighbour.storyId, reference.libraryId);

    await h.play.eraseStory(storyId);

    assert.deepEqual(await findWords(words), []);
    // The reference Library, and the story of the neighbour that uses it too, keep every word.
    assert.deepEqual(await findWords(others), kept);
    assert.deepEqual(
      await rowsOf(neighbour.storyId, reference.libraryId),
      theirs,
    );
    // The erased story's own names for its references are gone.
    assert.deepEqual(
      await h.rows(
        `select alias from story_configuration_reference where story_id = $1
          and alias like 'atlas%'`,
        [storyId],
      ),
      [],
    );
    for (const actor of [owner, reader, other]) {
      assert.deepEqual(
        await h.play.readLibrary(actor, { storyId, passage: 1 }),
        { refused: 'not_found' },
      );
    }
    const inspection = h.inspection(owner);
    assert.ok(inspection !== null);
    const reads = JSON.stringify([
      granted(await h.play.readStory(owner, storyId)),
      granted(await h.play.listPassages(owner, storyId)),
      granted(await h.play.listStories(owner)),
      granted(await inspection.listSteps(owner, storyId)),
    ]);
    for (const word of Object.values(words)) {
      assert.ok(!reads.includes(word), `a read still says ${word}`);
    }

    // A repeat gives the files other meaningless ids (SP-318) and changes nothing else.
    const allButFileIds = async () => {
      const { 'public.story_workspace_revision': _ids, ...tables } =
        await snapshot(h);
      return tables;
    };
    const erased = await allButFileIds();
    await h.play.eraseStory(storyId);
    assert.deepEqual(await allButFileIds(), erased);
    assert.deepEqual(await findWords(words), []);
  });

  it('SP-479 SP-131 while a document of the Library is referred to nothing is erased, and a repeat then erases all', async () => {
    const owner = await h.participant();
    const { storyId, words } = await fullStory(owner);
    await h.exec(
      'create table consumer_of_library (document_id uuid references collection_document (id))',
    );
    await h.exec(
      `insert into consumer_of_library
       select d.id from collection_document d
         join story s on s.managed_collection_id = d.collection_id
        where s.id = $1 limit 1`,
      [storyId],
    );
    const before = await snapshot(h);

    await assert.rejects(h.play.eraseStory(storyId), /Library/);

    assert.deepEqual(await snapshot(h), before);
    await h.exec('drop table consumer_of_library');
    await h.play.eraseStory(storyId);
    assert.deepEqual(await findWords(words), []);
  });
});

describe('a Story Prompt changed while its story is erased', () => {
  async function race(first: 'save' | 'erasure') {
    const owner = await h.participant();
    const { storyId, words } = await setUp(owner);
    const saved = marker('saved');
    const save = () =>
      h.play.changePrompt(owner, { storyId, revision: 1, prompt: saved });
    const erase = () => h.play.eraseStory(storyId);
    const held = await holdStory(h, storyId);
    let answer: ReturnType<typeof save> | undefined;
    let erased: Promise<void> | undefined;
    try {
      if (first === 'save') {
        answer = save();
        await h.waitUntilBlocked(1);
        erased = erase();
      } else {
        erased = erase();
        await h.waitUntilBlocked(1);
        answer = save();
      }
      await h.waitUntilBlocked(2);
    } finally {
      await held.finish();
    }
    const [result] = await Promise.all([answer, erased]);
    return { result, left: await findWords({ ...words, saved }) };
  }

  it('SP-480 a change that waits behind the erasure is answered not_found and stores nothing', async () => {
    assert.deepEqual(await race('erasure'), {
      result: { refused: 'not_found' },
      left: [],
    });
  });

  it('SP-479 a Story Prompt saved just before the erasure is erased by it', async () => {
    assert.deepEqual(await race('save'), {
      result: { revision: 2 },
      left: [],
    });
  });
});
