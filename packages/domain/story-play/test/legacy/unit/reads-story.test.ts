import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { selectAnswer } from '../../fixtures/scripted-world.js';
import type {
  LaunchView,
  OperationView,
} from '../../../src/legacy/commands/status.js';
import {
  hasFirstPassage,
  playerPhaseOf,
  readPlayerPhase,
  type StoryState,
} from '../../../src/legacy/progress/player-phase.js';
import { readHome } from '../../../src/legacy/reads/home.js';
import { readStoryView } from '../../../src/legacy/reads/story-view.js';
import {
  homeViewSchema,
  storyViewSchema,
  type LaunchViewDto,
  type OperationViewDto,
} from '../../../src/legacy/schemas/index.js';

// The status DTOs and the status reads describe the same shapes, in both directions.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Plain<T> = T extends object
  ? { -readonly [K in keyof T]: Plain<T[K]> }
  : T;
const launchAligned: Same<keyof LaunchView, keyof LaunchViewDto> = true;
const launchTyped = (view: Plain<LaunchView>): LaunchViewDto => view;
const operationAligned: Same<keyof OperationView, keyof OperationViewDto> =
  true;
const operationTyped = (view: Plain<OperationView>): OperationViewDto => view;

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = { userId: 'u' };

const state = (over: Partial<StoryState> = {}): StoryState => ({
  storyId: id(1),
  admissionId: id(2),
  purpose: 'continuation',
  openingPolicy: null,
  openingBlock: null,
  chosenOptionOrdinal: 0,
  attemptId: id(3),
  status: 'running',
  startState: 'started',
  usageOperationId: id(4),
  publicationId: null,
  ...over,
});

test('the status DTO keys match the status reads', () => {
  assert.equal(launchAligned, true);
  assert.equal(operationAligned, true);
  assert.equal(typeof launchTyped, 'function');
  assert.equal(typeof operationTyped, 'function');
});

test('the phase comes only from admission, attempt, publication and block', () => {
  const init = { purpose: 'initialization' } as const;
  const published = { publicationId: id(5), status: 'published' } as const;
  for (const [over, phase] of [
    [{ startState: 'pending' }, 'preparing'],
    [{}, 'writing'],
    [init, 'preparing'],
    [{ status: 'sealed' }, 'awaiting_publication'],
    [{ status: 'held' }, 'held'],
    [{ status: 'failed_known' }, 'failed'],
    [{ status: 'published', publicationId: null }, 'preparing'],
    [published, 'completed'],
    [{ ...init, ...published, openingPolicy: 'continue' }, 'preparing'],
    [{ ...init, ...published, openingPolicy: 'hold' }, 'held'],
    [{ ...init, ...published, openingBlock: 'consent_expired' }, 'held'],
    [
      { purpose: 'prepared-opening', attemptId: null, status: null },
      'preparing',
    ],
  ] as const) {
    assert.equal(playerPhaseOf(state(over)), phase, JSON.stringify(over));
  }
  assert.equal(playerPhaseOf(undefined), 'preparing');
  assert.equal(hasFirstPassage(state()), true);
  assert.equal(hasFirstPassage(state({ purpose: 'opening' })), false);
  assert.equal(
    hasFirstPassage(state({ ...init, publicationId: id(5) })),
    false,
  );
});

interface World {
  members?: object[];
  states?: StoryState[];
  launches?: { launchId: string; storyId: string; title: string }[];
  head?: Record<string, unknown>;
  receipts?: { operationId: string; kind: string }[];
  fail?: string;
  canPlay?: boolean;
}

/** Answers each read by its table and selected fields. It has no write. */
function fakeDb(world: World): Db {
  const rowsOf = (table: string, fields: string[]): readonly object[] => {
    if (world.fail === table) {
      throw new Error('read failed');
    }
    switch (table) {
      case 'story_member':
        if (fields.includes('storyId')) {
          return world.members ?? [];
        }
        if (world.canPlay === undefined) {
          return [];
        }
        return [{ id: id(9), canRead: true, canPlay: world.canPlay }];
      case 'story_play_command':
        return fields.includes('title')
          ? (world.launches ?? []).map(({ launchId, ...rest }) => ({
              commandKey: launchId,
              ...rest,
            }))
          : (world.receipts ?? []).map(({ operationId, ...rest }) => ({
              commandKey: operationId,
              ...rest,
            }));
      case 'story_play_admission':
        if (fields.includes('purpose')) {
          // The three joined `id` columns are told apart by their table.
          return (world.states ?? []).map((row) => ({
            ...row,
            'story_play_admission.id': row.admissionId,
            'story_play_attempt.id': row.attemptId,
            'story_publication.id': row.publicationId,
          }));
        }
        return fields.join() === 'id'
          ? []
          : [{ openingPolicy: 'hold', openingBlock: null }];
      case 'story_publication':
        return world.head ? [world.head] : [];
      case 'story':
        return fields.includes('title') ? [{ title: ' ' }] : [];
      default:
        throw new Error(`unexpected read of ${table}`);
    }
  };
  return scriptedDatabase(({ text }) => selectAnswer(text, rowsOf) ?? []).db;
}

const member = (n: number) => ({
  storyId: id(n),
  title: 'T',
  canRead: true,
  canPlay: true,
  createdAt: '2026-01-01 10:00:00+00',
});

test('Home is begin, continue (also while preparing) or my-stories', async () => {
  const none = await readHome(fakeDb({}), actor);
  assert.deepEqual(none, { view: 'begin', launches: [], moreLaunches: false });

  for (const [states, phase, firstPublished] of [
    [[state({ purpose: 'initialization' })], 'preparing', false],
    [[state({ publicationId: id(5) })], 'completed', true],
  ] as const) {
    const one = await readHome(
      fakeDb({ members: [member(1)], states: [...states] }),
      actor,
    );
    assert.deepEqual(homeViewSchema.parse(one), one);
    assert.ok(one.view === 'continue');
    assert.equal(one.story.phase, phase);
    assert.equal(one.story.firstPublished, firstPublished);
  }

  const two = await readHome(
    fakeDb({
      members: [member(1), member(2)],
      states: [state({ status: 'failed_known' })],
      launches: [{ launchId: id(7), storyId: id(1), title: '' }],
    }),
    actor,
  );
  assert.equal(two.view, 'my-stories');
  assert.deepEqual(two.launches, [
    {
      launchId: id(7),
      storyId: id(1),
      title: 'Untitled story',
      phase: 'failed',
    },
  ]);
});

test('a partial Home read throws instead of answering empty', async () => {
  await assert.rejects(
    readHome(fakeDb({ fail: 'story_play_command' }), actor),
    (error: Error) => String(error.cause).includes('read failed'),
  );
});

test('a foreign and a missing story view are one refusal', async () => {
  await assert.rejects(readStoryView(fakeDb({}), actor, { storyId: id(1) }), {
    name: 'AuthorityDenied',
  });
});

test('a held foundation offers the opening review to a player only', async () => {
  const world: World = {
    canPlay: true,
    head: { id: id(5), sequence: 1, kind: 'foundation' },
    states: [
      state({
        purpose: 'initialization',
        openingPolicy: 'hold',
        publicationId: id(5),
      }),
    ],
  };
  const view = await readStoryView(fakeDb(world), actor, { storyId: id(1) });
  assert.deepEqual(storyViewSchema.parse(view), view);
  assert.equal(view.title, 'Untitled story');
  assert.equal(view.phase, 'held');
  assert.equal(view.publication, null);
  assert.equal(view.activeOperation, null);
  assert.deepEqual(view.actions, {
    reviewOpeningCost: { expectedFoundationId: id(5) },
  });
  const reader = await readStoryView(
    fakeDb({ ...world, canPlay: false }),
    actor,
    { storyId: id(1) },
  );
  assert.deepEqual(reader.actions, {});
  // The same publication state with other actions is another version.
  assert.notEqual(reader.version, view.version);
  assert.equal(
    storyViewSchema.safeParse({ ...view, progress: 1 }).success,
    false,
  );
});

test('an own pending operation is shown; a launch receipt is not one', async () => {
  const world: World = {
    canPlay: true,
    states: [
      state({
        purpose: 'initialization',
        chosenOptionOrdinal: null,
        startState: 'pending',
      }),
    ],
    receipts: [{ operationId: id(7), kind: 'retry' }],
  };
  const view = await readStoryView(fakeDb(world), actor, { storyId: id(1) });
  assert.deepEqual(view.activeOperation, {
    operationId: id(7),
    admissionId: id(2),
    attemptId: id(3),
    state: 'queued',
  });
  const launched = await readStoryView(
    fakeDb({ ...world, receipts: [{ operationId: id(7), kind: 'launch' }] }),
    actor,
    { storyId: id(1) },
  );
  assert.equal(launched.activeOperation, null);
});

test('the stream revision changes with the attempt state', async () => {
  const revisionOf = (over: Partial<StoryState>) => {
    const db = fakeDb({ states: [state(over)] });
    return Promise.resolve(db.transaction((tx) => readPlayerPhase(tx, id(1))));
  };
  assert.notEqual(
    (await revisionOf({})).revision,
    (await revisionOf({ status: 'sealed' })).revision,
  );
});
