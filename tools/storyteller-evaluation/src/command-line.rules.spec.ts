import { expect, test } from 'vitest';

import { readCommandLine, toTrialLine } from './command-line.rules.js';
import type { TrialEnd } from './trial/trial.types.js';

test.each([
  { args: ['check'], command: { kind: 'check' } },
  { args: [], command: { kind: 'play', names: [], trials: 3 } },
  {
    args: ['--case', 'bell', '--case=lamp'],
    command: { kind: 'play', names: ['bell', 'lamp'], trials: 3 },
  },
  {
    args: ['--trials', '5', '--out', 'run.json'],
    command: { kind: 'play', names: [], trials: 5, out: 'run.json' },
  },
])(
  'EVL-34 EVL-42 EVL-49 EVL-50 EVL-61 the command line $args is read',
  ({ args, command }) => {
    expect(readCommandLine(args)).toStrictEqual(command);
  },
);

test.each([
  { args: ['chekc'] },
  { args: ['check', 'bell'] },
  { args: ['check', '--case', 'bell'] },
  { args: ['bell'] },
  { args: ['--case'] },
  { args: ['--live'] },
  { args: ['--model', 'openai/gpt-4o-mini'] },
  { args: ['--trials', '0'] },
  { args: ['--trials', 'two'] },
  { args: ['--out'] },
])('EVL-27 EVL-42 the command line $args is refused', ({ args }) => {
  expect(readCommandLine(args)).toStrictEqual({ kind: 'refused' });
});

const ENDS: { readonly end: TrialEnd; readonly line: string }[] = [
  { end: { kind: 'played' }, line: 'bell (trial 2): played' },
  {
    end: { kind: 'failed', step: 2, reason: 'work_limit' },
    line: 'bell (trial 2): failed at step 2: work_limit',
  },
  {
    end: { kind: 'broken', reason: 'deadline' },
    line: 'bell (trial 2): broken: deadline',
  },
];

test.each(ENDS)('EVL-58 a trial is told as "$line"', ({ end, line }) => {
  expect(toTrialLine({ name: 'bell', trial: 2, end, missed: [] })).toBe(line);
});

test('EVL-64 each missed expectation has a line of its own', () => {
  const missed = [{ number: 2, target: 'passage', operator: 'omits' }] as const;

  const told = toTrialLine({
    name: 'bell',
    trial: 1,
    end: { kind: 'played' },
    missed,
  });

  expect(told).toBe(
    'bell (trial 1): played\nbell (trial 1): missed expectation 2 (passage omits)',
  );
});
