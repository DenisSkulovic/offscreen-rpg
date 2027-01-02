import { expect, test } from 'vitest';

import {
  makeAnswer,
  makePlayableCase,
} from '../../test/fixtures/playable-case.js';
import { planRun } from './run-plan.rules.js';

const BELL = makePlayableCase({ name: 'bell' });
const LAMP = makePlayableCase({ name: 'lamp' });
const KEPT = makePlayableCase({ name: 'kept', content: { heldOut: true } });

const LAST = makePlayableCase({ name: 'last', content: { heldOut: true } });

test('EVL-39 EVL-52 a run without names plans every case that is not held out, and names the others', () => {
  expect(planRun([BELL, KEPT, LAMP], [], false)).toStrictEqual({
    kind: 'planned',
    cases: [BELL, LAMP],
    leftOut: ['kept'],
    unrecorded: [],
  });
});

test.each([
  { names: [], cases: [KEPT, LAST], leftOut: [] },
  { names: ['last'], cases: [LAST], leftOut: ['kept'] },
])(
  'EVL-52 EVL-63 a held-out run that names $names plans no other case',
  ({ names, cases, leftOut }) => {
    expect(planRun([BELL, KEPT, LAST], names, true)).toStrictEqual({
      kind: 'planned',
      cases,
      leftOut,
      unrecorded: [],
    });
  },
);

test('EVL-50 a run with names plans only those cases, each once', () => {
  expect(planRun([BELL, KEPT, LAMP], ['lamp', 'lamp'], false)).toStrictEqual({
    kind: 'planned',
    cases: [LAMP],
    leftOut: ['kept'],
    unrecorded: [],
  });
});

test.each([
  {
    cases: [BELL, KEPT],
    names: ['bell', 'bel', 'kept'],
    heldOut: false,
    refusals: ['bel: no case has this name', 'kept: is held out'],
  },
  {
    cases: [BELL, KEPT],
    names: ['kept', 'bell'],
    heldOut: true,
    refusals: ['bell: is not held out'],
  },
  { cases: [KEPT], names: [], heldOut: false, refusals: ['no case to play'] },
  { cases: [BELL], names: [], heldOut: true, refusals: ['no case to play'] },
])(
  'EVL-57 a run of $names is refused with $refusals',
  ({ cases, names, heldOut, refusals }) => {
    expect(planRun(cases, names, heldOut)).toStrictEqual({
      kind: 'refused',
      refusals,
    });
  },
);

const HEARD = makePlayableCase({
  name: 'heard',
  recordings: [{ trial: 2, answers: [makeAnswer()] }],
});

test('EVL-78 EVL-79 a replay plans the cases with a recording and names the others', () => {
  expect(planRun([BELL, HEARD, KEPT, LAMP], [], false, true)).toStrictEqual({
    kind: 'planned',
    cases: [HEARD],
    leftOut: ['kept'],
    unrecorded: ['bell', 'lamp'],
  });
});

test.each([
  {
    cases: [BELL, HEARD],
    names: ['bell', 'heard'],
    refusals: ['bell: has no recording'],
  },
  { cases: [BELL], names: [], refusals: ['no case to play'] },
])(
  'EVL-79 a replay of $names is refused with $refusals',
  ({ cases, names, refusals }) => {
    expect(planRun(cases, names, false, true)).toStrictEqual({
      kind: 'refused',
      refusals,
    });
  },
);
