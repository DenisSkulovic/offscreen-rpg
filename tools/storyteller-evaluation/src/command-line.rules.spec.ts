import { expect, test } from 'vitest';

import {
  failsCommand,
  readCommandLine,
  toTrialLine,
} from './command-line.rules.js';
import type { TrialEnd } from './trial/trial.types.js';

test.each([
  { args: ['check'], command: { kind: 'check' } },
  { args: [], command: { kind: 'play', names: [] } },
  {
    args: ['--case', 'bell', '--case=lamp'],
    command: { kind: 'play', names: ['bell', 'lamp'] },
  },
])('EVL-42 EVL-50 the command line $args is read', ({ args, command }) => {
  expect(readCommandLine(args)).toStrictEqual(command);
});

test.each([
  { args: ['chekc'] },
  { args: ['check', 'bell'] },
  { args: ['check', '--case', 'bell'] },
  { args: ['bell'] },
  { args: ['--case'] },
  { args: ['--live'] },
  { args: ['--model', 'openai/gpt-4o-mini'] },
])('EVL-27 EVL-42 the command line $args is refused', ({ args }) => {
  expect(readCommandLine(args)).toStrictEqual({ kind: 'refused' });
});

const ENDS: { readonly end: TrialEnd; readonly line: string }[] = [
  { end: { kind: 'played' }, line: 'bell: played' },
  {
    end: { kind: 'failed', step: 2, reason: 'work_limit' },
    line: 'bell: failed at step 2: work_limit',
  },
  {
    end: { kind: 'broken', reason: 'deadline' },
    line: 'bell: broken: deadline',
  },
];

test.each(ENDS)('EVL-58 a trial is told as "$line"', ({ end, line }) => {
  expect(toTrialLine({ name: 'bell', end, missed: [] })).toBe(line);
});

const MISSED = [{ number: 2, target: 'passage', operator: 'omits' }] as const;

test('EVL-64 each missed expectation has a line of its own', () => {
  const end = { kind: 'played' } as const;

  const told = toTrialLine({ name: 'bell', end, missed: MISSED });

  expect(told).toBe('bell: played\nbell: missed expectation 2 (passage omits)');
});

test.each([
  { fault: 'nothing', end: ENDS[0]?.end, missed: [], fails: false },
  { fault: 'a miss alone', end: ENDS[0]?.end, missed: MISSED, fails: true },
  { fault: 'a failed step', end: ENDS[1]?.end, missed: [], fails: true },
  { fault: 'a broken trial', end: ENDS[2]?.end, missed: [], fails: true },
])(
  'EVL-36 EVL-64 a trial with $fault fails the command: $fails',
  ({ end = { kind: 'played' }, missed, fails }) => {
    expect(failsCommand({ name: 'bell', end, missed })).toBe(fails);
  },
);
