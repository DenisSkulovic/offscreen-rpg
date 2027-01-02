import { expect, test } from 'vitest';

import {
  failsCommand,
  readCommandLine,
  toLeftOutLine,
  toRecordOutcome,
  toTrialLine,
  toUnrecordedLine,
} from './command-line.rules.js';
import type { TrialEnd } from './trial/trial.types.js';

test.each([
  { args: ['check'], command: { kind: 'check' } },
  {
    args: [],
    command: {
      kind: 'play',
      names: [],
      heldOut: false,
      trials: 3,
      replay: false,
    },
  },
  {
    args: ['--held-out'],
    command: {
      kind: 'play',
      names: [],
      heldOut: true,
      trials: 3,
      replay: false,
    },
  },
  {
    args: ['--case', 'bell', '--case=lamp'],
    command: {
      kind: 'play',
      names: ['bell', 'lamp'],
      heldOut: false,
      trials: 3,
      replay: false,
    },
  },
  {
    args: ['--trials', '5', '--out', 'run.json'],
    command: {
      kind: 'play',
      names: [],
      heldOut: false,
      trials: 5,
      replay: false,
      out: 'run.json',
    },
  },
  {
    args: ['--replay', '--case', 'bell', '--held-out'],
    command: {
      kind: 'play',
      names: ['bell'],
      heldOut: true,
      trials: 3,
      replay: true,
    },
  },
])(
  'EVL-34 EVL-42 EVL-49 EVL-50 EVL-61 EVL-63 the command line $args is read',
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
  { args: ['--record'] },
  { args: ['--replay', '--trials', '1'] },
  { args: ['--replay=bell'] },
  { args: ['--model', 'openai/gpt-4o-mini'] },
  { args: ['--trials', '0'] },
  { args: ['--trials', 'two'] },
  { args: ['--out'] },
  { args: ['--held-out=bell'] },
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

test('EVL-64 EVL-71 each missed expectation has a line of its own, which ends with its reason', () => {
  const missed = [
    {
      number: 2,
      target: 'passage',
      operator: 'omits',
      reason: 'step 1: found: "bell"',
    },
  ] as const;

  const told = toTrialLine({
    name: 'bell',
    trial: 1,
    end: { kind: 'played' },
    missed,
  });

  expect(told).toBe(
    'bell (trial 1): played\nbell (trial 1): missed expectation 2 (passage omits): step 1: found: "bell"',
  );
});

const MISSED = [
  {
    number: 1,
    target: 'prompt',
    operator: 'equals',
    reason: 'the Story Prompt is another text',
  },
] as const;

test.each([
  { fault: 'nothing', end: ENDS[0]?.end, missed: [], fails: false },
  { fault: 'a miss alone', end: ENDS[0]?.end, missed: MISSED, fails: true },
  { fault: 'a failed step', end: ENDS[1]?.end, missed: [], fails: true },
  { fault: 'a broken trial', end: ENDS[2]?.end, missed: [], fails: true },
])(
  'EVL-36 EVL-64 a trial with $fault fails the command: $fails',
  ({ end = { kind: 'played' }, missed, fails }) => {
    expect(failsCommand({ name: 'bell', trial: 1, end, missed })).toBe(fails);
  },
);

test.each([
  { complete: true, partial: false, marks: 'complete' },
  { complete: true, partial: true, marks: 'complete, partial' },
  { complete: false, partial: false, marks: 'incomplete' },
])(
  'EVL-35 EVL-64 a run that is $marks is told so, and fails unless complete',
  ({ complete, partial, marks }) => {
    const outcome = toRecordOutcome('run.json', { complete, partial });

    expect(outcome).toStrictEqual({
      line: `record: run.json (${marks})`,
      fails: !complete,
    });
  },
);

test('EVL-52 the held-out cases that a run left out are named, if there are any', () => {
  expect(toLeftOutLine(['bell', 'lamp'])).toBe(
    'left out, held out: bell, lamp',
  );
  expect(toLeftOutLine([])).toBeUndefined();
});

test('EVL-79 the cases that a replay has no recording for are named, if there are any', () => {
  expect(toUnrecordedLine(['bell', 'lamp'])).toBe('no recording: bell, lamp');
  expect(toUnrecordedLine([])).toBeUndefined();
});

test.each([
  'not replayable: not_recorded abc',
  'recording not written: Error: EACCES',
])('EVL-76 EVL-77 a trial with "%s" is told so, and fails', (problem) => {
  const told = {
    name: 'bell',
    trial: 1,
    end: { kind: 'played' },
    missed: [],
    problem,
  } as const;

  expect(toTrialLine(told)).toBe(
    `bell (trial 1): played\nbell (trial 1): ${problem}`,
  );
  expect(failsCommand(told)).toBe(true);
});
