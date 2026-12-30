// Specification: the Storyteller finds an old passage of its own story by its words
// (SP-405, SP-406, SP-409, SP-130, SP-320).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createTextStore } from '@offscreen/text-versioning/store';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { PublishedPassageRepository } from '../../src/writing/publication/published-passage.repository.js';
import { PublishedPassageService } from '../../src/writing/publication/published-passage.service.js';
import {
  call,
  provision,
  submitting,
  tools,
  type Fault,
  type Harness,
  type Participant,
  type ScriptedStep,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';
import { startWithOpening } from '../fixtures/start-opening.js';

const PROMISE = 'Mira swore on the drowned bell to return at midwinter.';
const OPENING = `The harbour was quiet.\n\n${PROMISE}`;

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

describe('a search of the passages', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  /** Runs the attempt that was started last. */
  async function write(steps: readonly ScriptedStep[], fault?: Fault) {
    const storyteller = h.storyteller(steps);
    const id = h.started.at(-1);
    assert.ok(id);
    const end = await h.runAttempt(id, storyteller, fault);
    assert.equal(end.state, 'published');
    return storyteller;
  }

  async function open(owner: Participant) {
    const { storyId } = admitted(
      await startWithOpening(h, owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        prompt: 'A lighthouse keeper finds a door in the cliff.',
      }),
    );
    await write(submitting({ text: OPENING }));
    return storyId;
  }

  async function choose(owner: Participant, storyId: string, passage: number) {
    admitted(await h.play.choose(owner, { storyId, passage, option: 0 }));
  }

  /** A passage with the words of another one, without the turn that would write it. */
  async function copyPassage(storyId: string, from: number, numbers: number[]) {
    await h.exec(
      `insert into story_passage (story_id, "number", title, text_id, options,
         profile_revision, library_edition, at_hand, step_id, published_at)
       select p.story_id, n, p.title, p.text_id, p.options, p.profile_revision,
         p.library_edition, p.at_hand, p.step_id, p.published_at
       from story_passage p, unnest($3::int[]) as n
       where p.story_id = $1 and p."number" = $2`,
      [storyId, from, numbers],
    );
  }

  it('SP-405 SP-406 SP-409 the Storyteller finds an early promise among 120 passages and reads it from the offset given, and nothing later or of another story', async () => {
    const owner = await h.participant();
    await open(owner);
    const storyId = await open(owner);
    await choose(owner, storyId, 1);
    await write(submitting({}));
    await copyPassage(
      storyId,
      2,
      Array.from({ length: 118 }, (_, i) => i + 3),
    );
    await choose(owner, storyId, 120);
    const offset = OPENING.indexOf(PROMISE);
    const storyteller = await write(
      [
        tools(call('passage_search', { query: 'drowned bell' })),
        tools(call('passage_read', { number: 1, offset })),
        tools(call('passage_read', { number: 122 })),
        ...submitting({}),
      ],
      {
        // A passage past the step's base, which no step can see before it was briefed.
        at: 'before_authorize',
        call: 1,
        run: () => copyPassage(storyId, 1, [122]),
      },
    );
    const result = (index: number) =>
      storyteller.requests[index]?.messages.at(-1)?.content ?? '';
    assert.ok(
      result(1).includes(
        `{"matches":[{"number":1,"offset":${String(offset)},"excerpt":"${PROMISE}"}],"found":1}`,
      ),
      result(1),
    );
    assert.ok(result(2).includes(`"text":"${PROMISE}"`), result(2));
    assert.match(result(3), /not-found/);
  });

  it('SP-130 SP-320 nothing of an erased story is found', async () => {
    const owner = await h.participant();
    const storyId = await open(owner);
    const passages = new PublishedPassageService(
      new PublishedPassageRepository(() => h.clock.now()),
      createTextStore(),
      { inTransaction: (work) => h.db.transaction(work) },
      {
        read: () => [],
        save: () => Promise.reject(new Error('a search saves no offer')),
      },
    );
    const search = () =>
      passages.searchPublished(storyId, { words: ['bell'], before: 2 });
    assert.equal((await search()).found, 1);
    await h.play.eraseStory(storyId);
    assert.deepEqual(await search(), { matches: [], found: 0, unread: [1] });
  });
});
