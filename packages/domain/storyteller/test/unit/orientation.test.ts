import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  composeOrientation,
  type ProfileForOrientation,
  type StepContext,
} from '../../src/orientation/compose.js';

const profile: ProfileForOrientation = {
  body: 'Write with patience.',
  creativeDefaults: { tone: { tags: ['wry'] } },
};

const opening: StepContext = {
  direction: 'A lighthouse keeper who counts ships.',
  effectiveSettings: { invention: { places: 'allowed' }, tone: ['wry'] },
  task: { kind: 'opening' },
  atHand: [
    {
      path: '/story/notes.md',
      title: 'Notes',
      versionId: 'v1',
      text: 'The tide table.',
    },
  ],
  references: ['tides'],
  limits: { toolCalls: 40, modelCalls: 6 },
};

const continuation: StepContext = {
  ...opening,
  task: {
    kind: 'continuation',
    latestPassage: 'The lamp turned.',
    chosenOption: 'Row out to the wreck.',
  },
};

test('STL-6 the same inputs give the same bytes, whatever the key order', () => {
  const again = composeOrientation(profile, {
    ...opening,
    effectiveSettings: { tone: ['wry'], invention: { places: 'allowed' } },
    limits: { modelCalls: 6, toolCalls: 40 },
  });
  assert.deepEqual(again, composeOrientation(profile, opening));
});

test('STL-6 the profile appears only in the instructions and the context only in the first message', () => {
  const { instructions, userInput } = composeOrientation(profile, opening);
  assert.match(instructions, /Write with patience\./);
  assert.match(instructions, /"wry"/);
  assert.doesNotMatch(instructions, /lighthouse/);
  assert.match(userInput, /A lighthouse keeper who counts ships\./);
  assert.match(userInput, /\/story\/notes\.md/);
  assert.match(userInput, /The tide table\./);
  assert.match(userInput, /\/reference\/tides/);
  assert.match(userInput, /"toolCalls":40/);
  assert.doesNotMatch(userInput, /Write with patience/);
});

test('STL-6 an opening states its task and a continuation carries the passage and chosen option', () => {
  assert.match(composeOrientation(profile, opening).userInput, /opening/);
  const { userInput } = composeOrientation(profile, continuation);
  assert.match(userInput, /The lamp turned\./);
  assert.match(userInput, /Row out to the wreck\./);
  assert.doesNotMatch(userInput, /<opening-task>/);
});

test('STL-6 absent creative defaults, references and documents say so', () => {
  const { instructions, userInput } = composeOrientation(
    { body: 'Plain.', creativeDefaults: null },
    { ...opening, atHand: [], references: [] },
  );
  assert.doesNotMatch(instructions, /creative-defaults/);
  assert.match(userInput, /References: none/);
  assert.match(userInput, /At hand: none/);
});

test('STL-6 a continuation without its passage or chosen option is refused', () => {
  assert.throws(() =>
    composeOrientation(profile, {
      ...opening,
      task: { kind: 'continuation', latestPassage: '', chosenOption: 'x' },
    }),
  );
  assert.throws(() =>
    composeOrientation(profile, {
      ...opening,
      task: { kind: 'continuation', latestPassage: 'x', chosenOption: '' },
    }),
  );
});
