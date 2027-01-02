import { expect, test } from 'vitest';

import { makePlayableCase } from '../../test/fixtures/playable-case.js';
import { planRun } from './run-plan.rules.js';

const BELL = makePlayableCase({ name: 'bell' });
const LAMP = makePlayableCase({ name: 'lamp' });
const KEPT = makePlayableCase({ name: 'kept', content: { heldOut: true } });

test('EVL-39 a run without names plans every case that is not held out', () => {
  expect(planRun([BELL, KEPT, LAMP], [])).toStrictEqual({
    kind: 'planned',
    cases: [BELL, LAMP],
  });
});

test('EVL-50 a run with names plans only those cases, each once', () => {
  expect(planRun([BELL, KEPT, LAMP], ['lamp', 'lamp'])).toStrictEqual({
    kind: 'planned',
    cases: [LAMP],
  });
});

test.each([
  {
    cases: [BELL, KEPT],
    names: ['bell', 'bel', 'kept'],
    refusals: ['bel: no case has this name', 'kept: is held out'],
  },
  { cases: [KEPT], names: [], refusals: ['no case to play'] },
])(
  'EVL-57 a run of $names is refused with $refusals',
  ({ cases, names, refusals }) => {
    expect(planRun(cases, names)).toStrictEqual({ kind: 'refused', refusals });
  },
);
