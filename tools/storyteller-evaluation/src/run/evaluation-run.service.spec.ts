import { Readable } from 'node:stream';

import { expect, test } from 'vitest';

import {
  makePlayableCase,
  makeTrialPlay,
} from '../../test/fixtures/playable-case.js';
import type { CheckedCase } from '../cases/case.types.js';
import type { TrialEnd } from '../trial/trial.types.js';
import { EvaluationRunService } from './evaluation-run.service.js';
import type { Run } from './evaluation-run.service.js';

const PLAYED = { kind: 'played' } as const;
const BROKEN = { kind: 'broken', reason: 'deadline' } as const;

const EXPECT = [
  { target: 'prompt', operator: 'equals', value: 'A bell.' },
  { target: 'prompt', operator: 'equals', value: 'A boat.' },
] as const;

interface Given {
  /** Each whole case with how its trial ends. */
  readonly ends: Readonly<Record<string, () => TrialEnd>>;
  readonly refused?: readonly CheckedCase[];
  readonly interrupted?: AbortSignal;
}

/** A run over these cases, and what it did in order. */
function setup({
  ends,
  refused = [],
  interrupted = new AbortController().signal,
}: Given) {
  const events: string[] = [];
  const tell = async (event: string) => {
    events.push(event);
    await Promise.resolve();
  };
  const evaluationRunService = new EvaluationRunService(
    {
      checkCases: async () =>
        await Promise.resolve([
          ...refused,
          ...Object.keys(ends).map((name) => ({
            kind: 'whole' as const,
            case: makePlayableCase({
              name,
              content: { expect: [...EXPECT] },
            }),
          })),
        ]),
    },
    {
      playTrial: async ({ name }) => {
        await tell(`play ${name}`);
        return makeTrialPlay(ends[name]?.() ?? BROKEN);
      },
    },
    {
      start: async () => {
        await tell('start');
      },
      close: async () => {
        await tell('close');
      },
    },
    interrupted,
  );
  return { evaluationRunService, events };
}

/** Plays every trial of a run that was not refused. */
async function playAll(run: Run) {
  return run.kind === 'planned'
    ? await Readable.from(run.trials).toArray()
    : run;
}

test('EVL-53 EVL-58 every planned case is played once on one server, also after a broken trial', async () => {
  const { evaluationRunService, events } = setup({
    ends: { bell: () => BROKEN, lamp: () => PLAYED },
  });

  const trials = await playAll(await evaluationRunService.playCases([]));

  expect(trials).toStrictEqual([
    { name: 'bell', end: BROKEN, missed: [] },
    {
      name: 'lamp',
      end: PLAYED,
      missed: [{ number: 2, target: 'prompt', operator: 'equals' }],
    },
  ]);
  expect(events).toStrictEqual(['start', 'play bell', 'play lamp', 'close']);
});

test('EVL-58 a trial is told before the next one is played', async () => {
  const { evaluationRunService, events } = setup({
    ends: { bell: () => PLAYED, lamp: () => PLAYED },
  });
  const run = await evaluationRunService.playCases([]);
  const trials = run.kind === 'planned' ? run.trials : undefined;

  const first = await trials?.[Symbol.asyncIterator]().next();

  expect(first?.value).toMatchObject({ name: 'bell', end: PLAYED });
  expect(events).toStrictEqual(['start', 'play bell']);
});

test('EVL-68 no trial begins after an interrupt, and the server is closed', async () => {
  const interrupt = new AbortController();
  const { evaluationRunService, events } = setup({
    ends: {
      bell: () => {
        interrupt.abort();
        return BROKEN;
      },
      lamp: () => PLAYED,
    },
    interrupted: interrupt.signal,
  });

  const trials = await playAll(await evaluationRunService.playCases([]));

  expect(trials).toStrictEqual([{ name: 'bell', end: BROKEN, missed: [] }]);
  expect(events).toStrictEqual(['start', 'play bell', 'close']);
});

test('EVL-9 EVL-58 a run with a refused case names every refusal and plays nothing', async () => {
  const { evaluationRunService, events } = setup({
    ends: { lamp: () => PLAYED },
    refused: [
      {
        kind: 'refused',
        name: 'bell',
        refusals: ['case.json: is missing', 'a.txt: is no file'],
      },
    ],
  });

  const run = await evaluationRunService.playCases(['lamp']);

  expect(run).toStrictEqual({
    kind: 'refused',
    refusals: ['bell: case.json: is missing', 'bell: a.txt: is no file'],
  });
  expect(events).toStrictEqual([]);
});

test('EVL-57 a run of an unknown case is refused before anything is started', async () => {
  const { evaluationRunService, events } = setup({
    ends: { lamp: () => PLAYED },
  });

  const run = await evaluationRunService.playCases(['lmap']);

  expect(run).toStrictEqual({
    kind: 'refused',
    refusals: ['lmap: no case has this name'],
  });
  expect(events).toStrictEqual([]);
});

test('EVL-58 the server is closed also when playing throws', async () => {
  const { evaluationRunService, events } = setup({
    ends: {
      bell: () => {
        throw new Error('no memory');
      },
    },
  });
  const run = await evaluationRunService.playCases([]);

  const playing = playAll(run);

  await expect(playing).rejects.toThrow('no memory');
  expect(events).toStrictEqual(['start', 'play bell', 'close']);
});

test('EVL-62 a trial that ended as failed misses every expectation', async () => {
  const failed = { kind: 'failed', step: 1, reason: 'work_limit' } as const;
  const { evaluationRunService } = setup({ ends: { bell: () => failed } });

  const trials = await playAll(await evaluationRunService.playCases([]));

  expect(trials).toMatchObject([{ missed: [{ number: 1 }, { number: 2 }] }]);
});

test('EVL-33 a broken trial has no expectation that is missed', async () => {
  const { evaluationRunService } = setup({ ends: { bell: () => BROKEN } });

  const trials = await playAll(await evaluationRunService.playCases([]));

  expect(trials).toStrictEqual([{ name: 'bell', end: BROKEN, missed: [] }]);
});
