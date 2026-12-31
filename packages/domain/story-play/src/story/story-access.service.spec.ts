// Specification: who may read and play a story (SP-33, SP-99). Stories is stubbed.
import { ParticipantService } from './participant.service.js';
import { openAccounts } from '../../test/fixtures/open-accounts.js';
import { StorySettingRepository } from './story-setting.repository.js';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { AuthorityDenied, createStoryServices } from '@offscreen/stories';
import { StoryAccessService } from './story-access.service.js';
import {
  STORY,
  USER,
  memberRow,
  serverOf,
  storyRow,
} from '../../test/fixtures/illustration-fixtures.js';
import { Refused, StoryPlayOutcomeUnknown } from './story-play.errors.js';

const { stories, members, captures, receipts } = createStoryServices();
const actor = { userId: USER };

const LIBRARY = '00000000-0000-4000-8000-0000000000a4';

function accessOver(canPlay: boolean, exists = true) {
  const { db } = serverOf({
    story: exists ? [storyRow({ managed_collection_id: LIBRARY })] : [],
    story_member: [memberRow(canPlay)],
  });
  return new StoryAccessService(
    db,
    stories,
    new ParticipantService(members, openAccounts),
    captures,
    receipts,
    new StorySettingRepository(),
  );
}

it('SP-99 a member reads, and plays only with the play capability', async () => {
  for (const canPlay of [true, false]) {
    const access = accessOver(canPlay);
    await access.inTransaction(async (tx) => {
      assert.equal(await access.mayRead(tx, actor, STORY), true);
      assert.equal(await access.mayPlay(tx, actor, STORY), canPlay);
    });
  }
});

it('SP-99 the play capability without the read capability plays nothing', async () => {
  const { db } = scriptedDatabase();
  const access = new StoryAccessService(
    db,
    stories,
    new ParticipantService(
      {
        requireCurrent: (
          _tx: unknown,
          { capability }: { capability: string },
        ) =>
          capability === 'read'
            ? Promise.reject(new AuthorityDenied())
            : Promise.resolve(Object.create(null)),
      },
      openAccounts,
    ),
    captures,
    receipts,
    new StorySettingRepository(),
  );
  await access.inTransaction(async (tx) => {
    assert.equal(await access.mayPlay(tx, actor, STORY), false);
  });
});

it('SP-33 SP-99 a missing story and a person who may not play are refused alike', async () => {
  for (const access of [accessOver(true, false), accessOver(false)]) {
    await assert.rejects(
      access.inTransaction((tx) => access.lockForPlay(tx, actor, STORY)),
      { name: 'Refused', message: 'not_found' },
    );
  }
  const access = accessOver(true);
  await access.inTransaction((tx) => access.lockForPlay(tx, actor, STORY));
});

it('SP-33 a read runs in one repeatable read snapshot', async () => {
  const { db, statements } = scriptedDatabase();
  const access = new StoryAccessService(
    db,
    stories,
    new ParticipantService(members, openAccounts),
    captures,
    receipts,
    new StorySettingRepository(),
  );
  await access.inSnapshot(() => Promise.resolve());
  assert.ok(statements.some(({ text }) => /repeatable read/i.test(text)));
});

it('SP-99 a failed membership read is an error, never the answer that the story is not there', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "story_member"',
      answer: new Error('connection lost'),
    },
  ]);
  const access = new StoryAccessService(
    db,
    stories,
    new ParticipantService(members, openAccounts),
    captures,
    receipts,
    new StorySettingRepository(),
  );
  for (const check of ['mayRead', 'mayPlay'] as const) {
    await assert.rejects(
      access.inTransaction((tx) => access[check](tx, actor, STORY)),
    );
  }
});

/** The two reads this service makes of Stories for the services that need them. */
interface StoryReads {
  inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  readConfiguration(
    tx: Tx,
    storyId: string,
    revision?: number,
  ): Promise<{ readonly configurationRevision: number }>;
  readCreation(
    tx: Tx,
    who: { readonly userId: string },
    clientKey: string,
  ): Promise<unknown>;
}

it('SP-33 a captured configuration is read from Stories in the caller’s transaction, at the revision asked for', async () => {
  const asked: unknown[] = [];
  const { db } = scriptedDatabase();
  const answer = { configurationRevision: 3 };
  const access: StoryReads = new StoryAccessService(
    db,
    stories,
    new ParticipantService(members, openAccounts),
    {
      readForAdmission: (_tx: unknown, storyId: string, revision?: number) => {
        asked.push([storyId, revision]);
        return Promise.resolve(Object.assign(Object.create(null), answer));
      },
    },
    receipts,
    new StorySettingRepository(),
  );
  await access.inTransaction(async (tx) => {
    assert.equal(
      (await access.readConfiguration(tx, STORY, 3)).configurationRevision,
      3,
    );
    await access.readConfiguration(tx, STORY);
  });
  assert.deepEqual(asked, [
    [STORY, 3],
    [STORY, undefined],
  ]);
});

it('SP-18 the receipt of a start is read from Stories for the actor and client key', async () => {
  const asked: unknown[] = [];
  const { db } = scriptedDatabase();
  const access: StoryReads = new StoryAccessService(
    db,
    stories,
    new ParticipantService(members, openAccounts),
    captures,
    {
      readCreation: (_tx: unknown, who: unknown, clientKey: string) => {
        asked.push([who, clientKey]);
        return Promise.resolve({ kind: 'replayed' as const, storyId: STORY });
      },
    },
    new StorySettingRepository(),
  );
  const read = await access.inTransaction((tx) =>
    access.readCreation(tx, actor, 'key'),
  );
  assert.deepEqual(read, { kind: 'replayed', storyId: STORY });
  assert.deepEqual(asked, [[actor, 'key']]);
});

it('STY-72 a story’s Library is named by its id and changed in the story’s scope', async () => {
  const access = accessOver(true);
  const library = await access.inTransaction((tx) =>
    access.readStoryLibrary(tx, STORY, USER),
  );
  assert.deepEqual(library, {
    libraryId: LIBRARY,
    manager: { scopeId: `story:${STORY}`, actorId: USER },
  });
});

it('SP-62 the Library of a story that is not there is an error', async () => {
  const access = accessOver(true, false);
  await assert.rejects(
    access.inTransaction((tx) => access.readStoryLibrary(tx, STORY, USER)),
    { message: 'story not found' },
  );
});

it('SP-271 a command that spends nothing: a lost answer to its commit is an unknown outcome', async () => {
  const over = (...script: Parameters<typeof scriptedDatabase>) =>
    new StoryAccessService(
      scriptedDatabase(...script).db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    );
  const lost = new Error('connection lost');
  await assert.rejects(
    over([{ statement: /^commit/i, answer: lost }]).inCommandTransaction(() =>
      Promise.resolve({}),
    ),
    StoryPlayOutcomeUnknown,
  );
  await assert.rejects(
    over().inCommandTransaction(() => Promise.reject(lost)),
    lost,
  );
  assert.deepEqual(
    await over().inCommandTransaction(() =>
      Promise.reject(new Refused({ refused: 'starter_unavailable' })),
    ),
    { refused: 'starter_unavailable' },
  );
});
