// Specification: how stored rows read to a participant (SP-46, SP-85, SP-92, SP-95). That an
// unpublished step reads as writing or failed, and how lost text reads, are proved in
// story-reading.service.spec.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  isWriting,
  type PassageRow,
  toPassage,
  toPassageSummary,
  toSetupCommands,
  toSetupState,
  toStepState,
} from './story-view.mapper.js';

const row: PassageRow = {
  storyId: 's',
  number: 2,
  stepId: 'step',
  textId: 't',
  title: 'Night',
  options: [{ label: 'on' }],
  profileRevision: 3,
  libraryEdition: 4,
  atHand: [],
  scene: null,
  publishedAt: '2026-01-02 03:04:05+00',
};
const capture = { profile: { profileId: 'p', revision: 1 } };
const text = (words: string) => ({
  id: 't',
  state: 'present' as const,
  text: words,
});

it('SP-92 only a step neither published, failed nor fenced is being written', () => {
  assert.deepEqual(
    ['admitted', 'running', 'sealed', 'published', 'failed', 'fenced'].map(
      (state) => isWriting({ state }),
    ),
    [true, true, true, false, false, false],
  );
});

it('SP-46 SP-85 a failed attempt reports its reason and retry, a fenced or unknown one as cancelled, a published one nothing', () => {
  const state = (name: string, failureReason: string | null) =>
    toStepState({ id: 'a', state: name, failureReason }, '500', []);
  const retry = { attemptId: 'a', maximum: '500' };
  assert.deepEqual(state('failed', 'paused'), {
    state: 'failed',
    reason: 'paused',
    retry,
  });
  for (const reason of [null, 'driver said something']) {
    assert.deepEqual(state('fenced', reason), {
      state: 'failed',
      reason: 'cancelled',
      retry,
    });
  }
  assert.equal(state('published', null), undefined);
});

it('SP-95 SP-84 a passage reads with its title, the chosen first option, the captured profile and its edition', () => {
  assert.deepEqual(
    toPassage({
      row,
      text: text('Fog.'),
      chosen: 0,
      capture,
      illustration: undefined,
    }),
    {
      number: 2,
      title: 'Night',
      text: 'Fog.',
      content: 'present',
      options: [{ label: 'on' }],
      chosen: 0,
      profile: { id: 'p', revision: 3 },
      edition: 4,
      publishedAt: '2026-01-02T03:04:05.000Z',
    },
  );
});

it('SP-84 a capture that cannot be read is an error, not a guess', () => {
  assert.throws(() =>
    toPassage({
      row,
      text: undefined,
      chosen: undefined,
      capture: {},
      illustration: undefined,
    }),
  );
});

it('SP-97 SP-95 a summary previews the first 160 characters, says an empty text is empty and omits an empty title', () => {
  const summary = toPassageSummary(row, text(`${'a'.repeat(160)}b`));
  assert.equal(summary.preview, 'a'.repeat(160));
  assert.equal(summary.title, 'Night');
  const empty = toPassageSummary({ ...row, title: '' }, text(''));
  assert.equal(empty.preview, '(empty)');
  assert.ok(!('title' in empty));
});

it('SP-378 a setup being written is told first, then the current one, then the failure', () => {
  const told = (state: string, currentSetup: number | null) =>
    toSetupState({
      attempt: { id: 'a', state, failureReason: null },
      currentSetup,
    });
  assert.deepEqual(
    [told('running', null), told('sealed', 1), told('failed', 1)],
    ['being_set_up', 'being_set_up', 'set_up'],
  );
  assert.deepEqual(
    [told('published', 1), told('failed', null), told('fenced', null)],
    ['set_up', 'setup_failed', 'setup_failed'],
  );
});

it('SP-373 a current setup is offered to be kept or to begin with, never both', () => {
  const offered = (current: number | null, decisionOpen: boolean) =>
    Object.keys(
      toSetupCommands({
        stepId: 'step',
        revision: 2,
        current,
        decisionOpen,
        maxima: { setup: '5', opening: '3' },
      }),
    );
  const always = ['requestSetup', 'changePrompt'];
  assert.deepEqual(offered(null, false), always);
  assert.deepEqual(offered(1, false), [...always, 'beginStory']);
  assert.deepEqual(offered(1, true), [...always, 'keepSetup']);
});

it('SP-364 SP-368 each paid command is offered with the revision of the Story Prompt', () => {
  const offered = toSetupCommands({
    stepId: 'step',
    revision: 2,
    current: 1,
    decisionOpen: false,
    maxima: { setup: '5', opening: '3' },
  });
  assert.deepEqual(
    [offered.requestSetup, offered.beginStory],
    [
      { stepId: 'step', revision: 2, maximum: '5' },
      { setup: 1, revision: 2, maximum: '3' },
    ],
  );
});
