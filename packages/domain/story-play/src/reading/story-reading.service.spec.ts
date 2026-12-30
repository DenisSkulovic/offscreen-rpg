// Specification: a participant's reads of a story, each authorized first (SP-18, SP-89 to SP-92,
// SP-97 to SP-99, SP-164, SP-200). The queries are proved in the integration suites.
import type { TextRead } from '../story/stored-text.rules.js';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { StoryReadingService } from './story-reading.service.js';
import type { AttemptRow, PassageRow } from './story-view.mapper.js';
import type { Picture } from '@offscreen/illustrations/schemas';
import { passagePageSchema, passageSchema } from '../schemas/index.js';
import {
  ATTEMPT,
  NOW,
  STORY,
  USER,
} from '../../test/fixtures/illustration-fixtures.js';

const actor = { userId: USER };
const STEP = '00000000-0000-4000-8000-0000000000c1';
const NOT_FOUND = { refused: 'not_found' };

const passage = (number: number): PassageRow => ({
  storyId: STORY,
  number,
  stepId: STEP,
  textId: `text-${String(number)}`,
  title: '',
  options: [{ label: 'on' }],
  profileRevision: 2,
  libraryEdition: null,
  atHand: [],
  scene: null,
  ends: false,
  publishedAt: NOW.toISOString(),
});

const attempt = (
  state: string,
  failureReason: string | null = null,
): AttemptRow => ({
  id: ATTEMPT,
  storyId: STORY,
  stepId: STEP,
  number: 1,
  state,
  failureReason,
  actorId: USER,
  operationId: ATTEMPT,
  executionRef: null,
  capMicrousd: 500,
  startDeadline: NOW.toISOString(),
  startedAt: null,
  cancelRequestedAt: null,
  proposal: null,
  recoveryExaminedAt: NOW.toISOString(),
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
});

const step = (kind: string, publishedPassage: number | null) => ({
  id: STEP,
  storyId: STORY,
  base: 0,
  kind,
  configurationRevision: 1,
  capture: { profile: { profileId: STORY, revisionId: STEP } },
  publishedPassage,
  setupNumber: null,
  createdAt: NOW.toISOString(),
});

interface Given {
  readonly readable?: boolean;
  readonly playable?: boolean;
  readonly administers?: boolean;
  readonly passages?: PassageRow[];
  readonly pending?: AttemptRow;
  readonly text?: TextRead;
  readonly published?: boolean;
  /** Whether the latest passage of each listed story ends it. */
  readonly ended?: boolean;
  /** How many stories the actor's page holds, or none of them with a first step. */
  readonly stories?: number;
  readonly unopened?: boolean;
  /** The pictures of a passage with offers, and how many are shown of each. */
  readonly pictures?: Picture[];
  readonly shown?: ReadonlyMap<number, number>;
}

const capture = { profile: { profileId: 'profile', revision: 1 } };

const storyIds = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
  );

function readingOver(given: Given = {}, reads: string[] = []) {
  const rows = given.passages ?? [];
  const records: ConstructorParameters<typeof StoryReadingService>[1] = {
    findLatestPassage: () => Promise.resolve(rows[0]),
    listBeginnings: (_tx: Tx, ids: readonly string[]) => {
      reads.push('beginnings');
      return Promise.resolve(
        given.unopened
          ? []
          : ids.toReversed().map((storyId) => ({
              storyId,
              kind: 'opening' as const,
              setupNumber: null,
              configurationRevision: 1,
              currentSetup: null,
              capture: { profile: { profileId: STORY, revisionId: STEP } },
              publishedPassage: given.published ? 1 : null,
              ended: given.ended ?? false,
              attempt: given.pending ?? null,
            })),
      );
    },
    findLatestStep: () =>
      Promise.resolve(
        given.pending && { step: step('continuation', null), setup: null },
      ),
    findLatestAttempt: () => Promise.resolve(given.pending),
    findStepCapture: () => Promise.resolve(capture),
    findChosenOption: () => Promise.resolve(undefined),
    findPassage: (_tx: Tx, _storyId: string, number: number) =>
      Promise.resolve(rows.find((r) => r.number === number)),
    listPassages: (
      _tx: Tx,
      _storyId: string,
      _before: number | undefined,
      limit: number,
    ) => Promise.resolve(rows.slice(0, limit)),
    listRecordedCalls: () => Promise.resolve([]),
  };
  const { db } = scriptedDatabase();
  return new StoryReadingService(
    {
      inTransaction: (work) => db.transaction(work),
      mayRead: () => Promise.resolve(given.readable ?? true),
      mayPlay: () => Promise.resolve(given.playable ?? true),
      readMode: () => Promise.resolve('scripted' as const),
      readTitle: () => Promise.resolve('Lamp'),
      readSetupPrompts: () => assert.fail('no setup is read'),
      readCreation: (_tx: unknown, _actor: unknown, key: string) =>
        Promise.resolve(
          key === 'made'
            ? { kind: 'replayed', storyId: STORY }
            : { kind: 'none' },
        ),
      listForMember: (_tx, _actor, input) =>
        Promise.resolve(
          input.cursor === 'bad'
            ? { kind: 'invalid-cursor' }
            : {
                kind: 'ok',
                items: storyIds(given.stories ?? 1).map((storyId) => ({
                  storyId,
                  title: 'Lamp',
                  canAdmin: given.administers ?? false,
                  canRead: true,
                  canPlay: true,
                })),
              },
        ),
    },
    records,
    {
      readTexts: (_tx: unknown, _storyId: string, ids: readonly string[]) =>
        Promise.resolve(
          ids.map((id) => ({
            id,
            ...(given.text === undefined
              ? { state: 'present', text: id }
              : { state: given.text.state }),
          })),
        ),
    },
    {
      offerFor: () => Promise.resolve({ state: 'pending' }),
      picturesFor: () => Promise.resolve(given.pictures),
      countsFor: () => Promise.resolve(given.shown ?? new Map()),
    },
    {
      findCurrentSetup: () => assert.fail('no setup is read'),
      findSetupRetryRefusal: () => assert.fail('no setup is read'),
      readStartOffer: (_actor, mode) =>
        Promise.resolve(
          mode === 'live' ? {} : { refused: 'mode_unavailable' as const },
        ),
    },
    {
      readNames: (_db, ids) => {
        reads.push('names');
        return Promise.resolve(new Map(ids.map((id) => [id, 'Teller'])));
      },
    },
  );
}

it('SP-99 who may not read a story finds neither it, its passages nor its start', async () => {
  const reading = readingOver({
    readable: false,
    playable: false,
    passages: [passage(1)],
  });
  assert.deepEqual(await reading.readStory(actor, STORY), NOT_FOUND);
  assert.deepEqual(await reading.listPassages(actor, STORY), NOT_FOUND);
  assert.deepEqual(await reading.readPassage(actor, STORY, 1), NOT_FOUND);
  assert.deepEqual(await reading.readStart(actor, 'made'), {
    state: 'not_found',
  });
  assert.deepEqual(await reading.readStart(actor, 'never'), {
    state: 'not_found',
  });
});

it('SP-89 SP-90 SP-91 the view shows the latest passage and says that an option can be chosen only to who may play', async () => {
  const given = { passages: [passage(3)] };
  const view = await readingOver(given).readStory(actor, STORY);
  assert.ok(!('refused' in view));
  assert.equal(view.mayChoose, true);
  assert.deepEqual(view.passage, {
    number: 3,
    text: 'text-3',
    content: 'present',
    options: [{ label: 'on' }],
    profile: { id: 'profile', revision: 2 },
    edition: 0,
    publishedAt: NOW.toISOString(),
    illustration: { state: 'pending' },
  });
  const reader = readingOver({ ...given, playable: false });
  const seen = await reader.readStory(actor, STORY);
  assert.ok(!('refused' in seen));
  assert.equal(seen.mayChoose, false);
});

it('SP-18 SP-46 SP-92 an unpublished step reads as writing, or as failed with its retry, and a published start as playable', async () => {
  for (const [given, shown] of [
    [attempt('running'), 'writing'],
    [attempt('failed', 'deadline'), 'failed'],
    [attempt('fenced'), 'failed'],
  ] as const) {
    const reading = readingOver({ passages: [passage(1)], pending: given });
    const view = await reading.readStory(actor, STORY);
    assert.ok(!('refused' in view));
    assert.equal(view.continuation?.state, shown);
    assert.equal(view.mayChoose, false);
  }
  const started = await readingOver({ pending: attempt('running') }).readStart(
    actor,
    'made',
  );
  assert.equal(started.state, 'being_started');
  assert.deepEqual(
    await readingOver({ published: true }).readStart(actor, 'made'),
    { state: 'playable', storyId: STORY },
  );
});

it('SP-97 the list shows the opening state, the profile name and the retry of a failed opening', async () => {
  for (const [given, state] of [
    [{ published: true }, 'playable'],
    [{ pending: attempt('running') }, 'being_started'],
    [{ pending: attempt('failed') }, 'opening_failed'],
  ] as const) {
    const page = await readingOver(given).listStories(actor);
    assert.ok(!('refused' in page));
    const [first] = page.items;
    assert.ok(first);
    assert.equal(first.state, state);
    assert.equal(first.profileName, 'Teller');
    assert.equal(first.retry !== undefined, state === 'opening_failed');
  }
  assert.deepEqual(await readingOver().listStories(actor, 'bad'), {
    refused: 'invalid_request',
  });
});

it('SP-233 a page of stories asks for its beginnings and its profile names once each', async () => {
  for (const stories of [1, 20]) {
    const reads: string[] = [];
    const page = await readingOver({ stories }, reads).listStories(actor);
    assert.ok(!('refused' in page));
    assert.deepEqual(
      page.items.map((item) => item.storyId),
      storyIds(stories),
    );
    assert.deepEqual(reads, ['beginnings', 'names']);
  }
});

it('SP-97 a listed story without its first step or its setting is an error', async () => {
  await assert.rejects(
    readingOver({ unopened: true }).listStories(actor),
    /story has no first step or no setting/,
  );
});

it('SP-94 passages come a page of 20 at a time, the next cursor the last number shown', async () => {
  const passages = Array.from({ length: 21 }, (_, i) => passage(21 - i));
  const reading = readingOver({ passages });
  const page = await reading.listPassages(actor, STORY);
  assert.ok(!('refused' in page));
  assert.equal(page.items.length, 20);
  assert.equal(page.next, '2');
  assert.deepEqual(await reading.listPassages(actor, STORY, 'x'), {
    refused: 'invalid_request',
  });
});

it('SP-164 missing, corrupt and erased text are told apart from present, and nothing is made up', async () => {
  for (const [state, content, preview] of [
    ['erased', 'erased', '(unavailable)'],
    ['missing', 'corrupt', '(unavailable)'],
    ['corrupt', 'corrupt', '(unavailable)'],
    ['present', 'corrupt', '(unavailable)'],
  ] as const) {
    const reading = readingOver({ passages: [passage(1)], text: { state } });
    const read = await reading.readPassage(actor, STORY, 1);
    assert.ok(!('refused' in read));
    assert.deepEqual([read.content, read.text], [content, '']);
    const page = await reading.listPassages(actor, STORY);
    assert.ok(!('refused' in page));
    assert.equal(page.items[0]?.preview, preview);
  }
});

it('SP-200 the start offer is what admission answers', async () => {
  assert.deepEqual(await readingOver().readStartOffer(actor, 'live'), {});
});

it('SP-384 a list entry says that who administers the story may rename it, and nobody else; the view says nothing of it', async () => {
  for (const administers of [true, false]) {
    const reading = readingOver({ passages: [passage(1)], administers });
    const view = await reading.readStory(actor, STORY);
    assert.ok(!('refused' in view));
    assert.ok(!('mayRename' in view));
    const page = await reading.listStories(actor);
    assert.ok(!('refused' in page));
    assert.equal(page.items[0]?.mayRename, administers ? true : undefined);
  }
});

const scene = {
  base: '#18232c',
  second: '#49535c',
  light: '#c79b62',
  direction: 'above',
  spread: 'focused',
  haze: 'faint',
  texture: 'rough',
} as const;
const style = { tone: 'red', glow: true, symbol: 'combat' } as const;

const isEnd = ([key]: readonly [string, unknown]) => key === 'ends';

/** The view, the read of a passage and the listed one, of one stored passage. */
async function readsOf(stored: Partial<PassageRow>) {
  const reading = readingOver({
    passages: [{ ...passage(1), ...stored }],
    playable: true,
  });
  const view = await reading.readStory(actor, STORY);
  const read = await reading.readPassage(actor, STORY, 1);
  const page = await reading.listPassages(actor, STORY);
  assert.ok(!('refused' in view) && !('refused' in read));
  assert.ok(!('refused' in page) && view.passage && page.items[0]);
  return { view, shown: view.passage, read, listed: page.items[0] };
}

it('SP-387 an option is offered alike with any style and without one', async () => {
  const option = { label: 'Draw', risk: 'A wound.' };
  const plain = await readsOf({ options: [option, { label: 'Wait' }] });
  const styled = await readsOf({
    options: [{ ...option, style }, { label: 'Wait' }],
  });
  const unstyled = ({ options }: (typeof plain)['read']) =>
    options.map((o) => ({ label: o.label, risk: o.risk }));
  assert.deepEqual(unstyled(styled.read), unstyled(plain.read));
  const around = ({ view }: typeof plain) => ({ ...view, passage: undefined });
  assert.deepEqual(around(styled), around(plain));
});

it('SP-390 the view and the read of a passage give its look, and every read of options their styles', async () => {
  const { shown, read, listed } = await readsOf({
    scene: { format: 1, ...scene },
    options: [{ label: 'Draw', style }, { label: 'Wait' }],
  });
  assert.deepEqual([shown.scene, read.scene], [scene, scene]);
  for (const { options } of [shown, read, listed]) {
    assert.deepEqual(
      options.map((option) => option.style),
      [style, undefined],
    );
  }
});

it('SP-391 a look that is missing or unknown is given as neutral, and such a style as plain', async () => {
  for (const stored of [
    null,
    { ...scene },
    { format: 2, ...scene },
    { format: 1, ...scene, texture: 'wet' },
    'cave',
  ]) {
    const { shown, read } = await readsOf({ scene: stored });
    assert.deepEqual(
      [shown.scene, read.scene],
      [undefined, undefined],
      JSON.stringify(stored),
    );
  }
  const unknown = await readsOf({
    scene: { format: 1, ...scene, sound: 'drip' },
    options: [
      { label: 'Draw', style: { ...style, tone: 'gold' } },
      { label: 'Wait', style: { ...style, sound: 'drip' } },
    ],
  });
  assert.deepEqual(unknown.read.scene, scene);
  assert.deepEqual(
    unknown.read.options.map((option) => [option.label, option.style]),
    [
      ['Draw', undefined],
      ['Wait', style],
    ],
  );
});

// Not built: a passage offers no pictures yet.

it('SP-437 the view, a passage and an entry say that a passage ends its story, and nothing of any other', async () => {
  const ending = await readsOf({ options: [], ends: true });
  const going = await readsOf({ ends: false });

  const saysOfTheEnd = ({ shown, read, listed }: typeof ending) =>
    [shown, read, listed].map((one) => Object.entries(one).filter(isEnd));
  const said = [['ends', true]];
  assert.deepEqual(saysOfTheEnd(ending), [said, said, said]);
  assert.deepEqual(saysOfTheEnd(going), [[], [], []]);
});

it('SP-438 the view of an ended story offers no next step', async () => {
  const { view } = await readsOf({ options: [], ends: true });

  assert.equal(view.mayChoose, false);
});

it('SP-439 an ended story is listed as ended, and the outcome of its start stays playable', async () => {
  const reading = readingOver({ published: true, ended: true });
  const page = await reading.listStories(actor);
  assert.ok(!('refused' in page));
  assert.equal(page.items[0]?.state, 'ended');
  assert.deepEqual(await reading.readStart(actor, 'made'), {
    state: 'playable',
    storyId: STORY,
  });
});

it('SP-422 the view and the read of a passage give its pictures', async () => {
  const pictures: Picture[] = [
    { number: 1, shape: 'square', state: 'offered', canAsk: true },
  ];
  const reading = readingOver({ passages: [passage(1)], pictures });
  const view = await reading.readStory(actor, STORY);
  assert.ok(!('refused' in view));
  assert.deepEqual(view.passage?.pictures, pictures);
  const read = await reading.readPassage(actor, STORY, 1);
  assert.deepEqual(passageSchema.parse(read).pictures, pictures);
});

it('SP-424 IL-43 an entry says how many pictures of a passage with offers are shown, and another entry stays as it was', async () => {
  const reading = readingOver({
    passages: [passage(2), passage(1)],
    shown: new Map([[2, 0]]),
  });
  const page = await reading.listPassages(actor, STORY);
  assert.ok(!('refused' in page));
  const [offering, other] = passagePageSchema.parse(page).items;
  assert.equal(offering?.pictures, 0);
  assert.ok(other && !('pictures' in other));
});
