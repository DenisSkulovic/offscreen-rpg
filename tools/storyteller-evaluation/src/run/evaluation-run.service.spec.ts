import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { expect, test } from 'vitest';

import {
  makeAnswer,
  makePlayableCase,
  makeTrialPlay,
} from '../../test/fixtures/playable-case.js';
import type { CheckedCase, PlayableCase } from '../cases/case.types.js';
import type { TrialPlay } from '../trial/trial.types.js';
import { EvaluationRunService } from './evaluation-run.service.js';
import type { Run } from './evaluation-run.service.js';
import type { RunRequest } from './run.types.js';

const PLAYED = makeTrialPlay({ kind: 'played' });
const BROKEN = makeTrialPlay({ kind: 'broken', reason: 'deadline' });
const FILE = 'out/evaluation/now.json';

const EXPECT = [
  { target: 'prompt', operator: 'equals', value: 'A bell.' },
  { target: 'prompt', operator: 'equals', value: 'A boat.' },
] as const;

interface Given {
  /** Each whole case with how its trials go. */
  readonly ends: Readonly<Record<string, () => TrialPlay>>;
  readonly changes?: Readonly<Record<string, Partial<PlayableCase['content']>>>;
  readonly refused?: readonly CheckedCase[];
  /** What a trial waits for before it ends. */
  readonly hold?: (name: string) => Promise<void>;
  /** Whether the file of the record is there already. */
  readonly taken?: boolean;
  readonly recordings?: Readonly<Record<string, PlayableCase['recordings']>>;
  /** How a replay of a case goes. */
  readonly replayed?: () => TrialPlay;
  /** What writing a recording fails with. */
  readonly writeFails?: Error;
  /** The one recording that cannot be written; without it none can. */
  readonly failing?: string;
}

/** A run over these cases, what it did in order and what it wrote. */
function setup({
  ends,
  changes = {},
  refused = [],
  taken = false,
  recordings = {},
  replayed,
  writeFails,
  failing,
  hold = async () => {
    await Promise.resolve();
  },
}: Given) {
  const events: string[] = [];
  const written: { file: string; record: unknown }[] = [];
  const running = { now: 0, most: 0 };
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
              ...(changes[name] && { content: changes[name] }),
              ...(recordings[name] && { recordings: recordings[name] }),
            }),
          })),
        ]),
    },
    {
      playTrial: async ({ name }, answers) => {
        if (answers !== undefined && replayed !== undefined) {
          await tell(`replay ${name} ${String(answers.length)}`);
          return replayed();
        }
        running.now += 1;
        running.most = Math.max(running.most, running.now);
        await tell(`play ${name}`);
        await hold(name);
        running.now -= 1;
        return ends[name]?.() ?? BROKEN;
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
    {
      readCheckout: async () => {
        await tell('read checkout');
        return { commit: 'abc', changed: true };
      },
      toRecordingFile: (name, trial) => `${name}/${String(trial)}.json`,
      isTaken: async () => await Promise.resolve(taken),
      writeNew: async (file, text) => {
        if (writeFails && file !== FILE && file === (failing ?? file)) {
          throw writeFails;
        }
        const record: unknown =
          typeof text === 'string' ? JSON.parse(text) : text;
        written.push({ file, record });
        await Promise.resolve();
      },
    },
  );
  return { evaluationRunService, events, written, running };
}

const ask = (changes: Partial<RunRequest> = {}): RunRequest => ({
  names: [],
  heldOut: false,
  trials: 3,
  file: FILE,
  interrupted: new AbortController().signal,
  ...changes,
});

/** Plays every trial of a run that was not refused, and writes its record. */
async function playAll(run: Run) {
  if (run.kind === 'refused') {
    return { trials: [], conclusion: run };
  }
  const trials = await Readable.from(run.trials).toArray();
  return { trials, conclusion: await run.conclude() };
}

test('EVL-49 EVL-53 EVL-58 every planned case is played three times on one server, also after a broken trial', async () => {
  const { evaluationRunService, events } = setup({
    ends: { bell: () => BROKEN, lamp: () => PLAYED },
  });

  const { trials } = await playAll(await evaluationRunService.playCases(ask()));

  expect(events.toSorted()).toStrictEqual(
    [
      'read checkout',
      'start',
      'close',
      ...['bell', 'lamp'].flatMap((name) =>
        Array.from({ length: 3 }, () => `play ${name}`),
      ),
    ].toSorted(),
  );
  // The checkout is that of the start of the run.
  expect(events.slice(0, 2)).toStrictEqual(['read checkout', 'start']);
  expect(events.at(-1)).toBe('close');
  expect(trials).toHaveLength(6);
  expect(trials).toContainEqual({
    name: 'lamp',
    trial: 3,
    end: PLAYED.end,
    missed: [],
  });
});

test('EVL-38 at most four trials run at once', async () => {
  const { evaluationRunService, running } = setup({
    ends: { bell: () => PLAYED, lamp: () => PLAYED, tower: () => PLAYED },
  });

  const { trials } = await playAll(await evaluationRunService.playCases(ask()));

  expect(trials).toHaveLength(9);
  expect(running.most).toBe(4);
});

test('EVL-58 a trial is told while another is still played', async () => {
  const { evaluationRunService } = setup({
    ends: { bell: () => PLAYED, lamp: () => PLAYED },
    // The trial of the lamp never ends.
    hold: async (name) => {
      await (name === 'lamp'
        ? new Promise<void>(() => undefined)
        : Promise.resolve());
    },
  });
  const run = await evaluationRunService.playCases(ask({ trials: 1 }));
  const trials = run.kind === 'planned' ? run.trials : undefined;

  const first = await trials?.[Symbol.asyncIterator]().next();

  expect(first?.value).toMatchObject({ name: 'bell', end: PLAYED.end });
});

test('EVL-68 no trial begins after an interrupt, the server is closed and the run is not complete', async () => {
  const interrupt = new AbortController();
  const { evaluationRunService, events } = setup({
    ends: {
      bell: () => {
        interrupt.abort();
        return BROKEN;
      },
    },
  });

  const { trials, conclusion } = await playAll(
    await evaluationRunService.playCases(
      ask({ trials: 9, interrupted: interrupt.signal }),
    ),
  );

  expect(trials).toHaveLength(4);
  expect(events.filter((event) => event === 'play bell')).toHaveLength(4);
  expect(events.at(-1)).toBe('close');
  expect(conclusion).toStrictEqual({ complete: false, partial: false });
});

test.each([
  { request: ask(), partial: false },
  { request: ask({ trials: 4 }), partial: false },
  { request: ask({ trials: 2 }), partial: true },
  { request: ask({ names: ['bell'] }), partial: true },
])(
  'EVL-29 EVL-35 a run of $request.trials trials, naming $request.names, is partial: $partial',
  async ({ request, partial }) => {
    const { evaluationRunService } = setup({ ends: { bell: () => PLAYED } });

    const { conclusion } = await playAll(
      await evaluationRunService.playCases(request),
    );

    expect(conclusion).toStrictEqual({ complete: true, partial });
  },
);

test.each([
  {
    end: PLAYED,
    missed: [
      {
        number: 2,
        target: 'prompt',
        operator: 'equals',
        reason: 'the Story Prompt is another text',
      },
    ],
  },
  {
    end: makeTrialPlay({ kind: 'failed', step: 1, reason: 'work_limit' }),
    missed: [1, 2].map((number) => ({
      number,
      target: 'prompt',
      operator: 'equals',
      reason: 'the turn of step 1 failed: work_limit',
    })),
  },
  { end: BROKEN, missed: [] },
])(
  'EVL-33 EVL-62 EVL-71 a trial that ended as $end.end.kind misses these expectations: $missed.length',
  async ({ end, missed }) => {
    const { evaluationRunService } = setup({
      ends: { bell: () => end },
      changes: { bell: { expect: [...EXPECT] } },
    });

    const { trials } = await playAll(
      await evaluationRunService.playCases(ask({ trials: 1 })),
    );

    expect(trials).toStrictEqual([
      { name: 'bell', trial: 1, end: end.end, missed },
    ]);
  },
);

const sha256 = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

test('EVL-30 EVL-31 EVL-32 EVL-43 EVL-44 EVL-45 EVL-46 EVL-47 EVL-56 EVL-71 the record names what was played, what came of it and what was judged', async () => {
  const { evaluationRunService, written } = setup({
    ends: { bell: () => PLAYED, lamp: () => BROKEN },
    changes: { bell: { expect: [...EXPECT] } },
  });
  const bell = makePlayableCase({
    name: 'bell',
    content: { expect: [...EXPECT] },
  });
  const caseDigest = sha256({
    content: bell.content,
    documents: bell.documents,
  });

  await playAll(await evaluationRunService.playCases(ask({ trials: 1 })));

  const lamp = makePlayableCase({ name: 'lamp' });
  const casesDigest = sha256([
    ['bell', caseDigest, sha256(bell.answer)],
    [
      'lamp',
      sha256({ content: lamp.content, documents: lamp.documents }),
      sha256(lamp.answer),
    ],
  ]);
  const [{ file, record } = { file: '', record: {} }] = written;
  expect(file).toBe(FILE);
  expect(record).toMatchObject({
    commit: 'abc',
    changed: true,
    casesDigest,
    route: { supplier: 'scripted', modelId: 'evaluation/scripted' },
    plan: { cases: ['bell', 'lamp'], trials: 1 },
    complete: true,
    partial: true,
    results: [
      {
        case: 'bell',
        trial: 1,
        caseDigest,
        answersDigest: sha256(bell.answer),
        end: PLAYED.end,
        attempts: PLAYED.attempts,
        requests: PLAYED.requests,
        prompt: 'A bell.',
        libraryBefore: [],
        steps: PLAYED.steps,
        ...PLAYED.facts,
        expectations: [
          { ...EXPECT[0], verdict: 'kept' },
          {
            ...EXPECT[1],
            verdict: 'missed',
            reason: 'the Story Prompt is another text',
          },
        ],
      },
      { case: 'lamp', end: BROKEN.end },
    ],
  });
  expect(record).not.toHaveProperty('results.1.expectations');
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

  const run = await evaluationRunService.playCases(ask({ names: ['lamp'] }));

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

  const run = await evaluationRunService.playCases(ask({ names: ['lmap'] }));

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
  const run = await evaluationRunService.playCases(ask({ trials: 1 }));

  const playing = playAll(run);

  await expect(playing).rejects.toThrow('no memory');
  expect(events).toStrictEqual([
    'read checkout',
    'start',
    'play bell',
    'close',
  ]);
});

test('EVL-34 a run whose record file exists is refused before anything is played', async () => {
  const { evaluationRunService, events } = setup({
    ends: { lamp: () => PLAYED },
    taken: true,
  });

  const run = await evaluationRunService.playCases(ask());

  expect(run).toStrictEqual({
    kind: 'refused',
    refusals: [`${FILE}: exists already`],
  });
  expect(events).toStrictEqual([]);
});

test.each([
  { heldOut: false, played: ['play bell'], leftOut: ['lamp'] },
  { heldOut: true, played: ['play lamp'], leftOut: [] },
])(
  'EVL-39 EVL-44 EVL-52 EVL-63 a run with held out $heldOut plays $played and records that it left out $leftOut',
  async ({ heldOut, played, leftOut }) => {
    const { evaluationRunService, events, written } = setup({
      ends: { bell: () => PLAYED, lamp: () => PLAYED },
      changes: { lamp: { heldOut: true } },
    });

    const run = await evaluationRunService.playCases(
      ask({ heldOut, trials: 1 }),
    );
    await playAll(run);

    expect(run).toMatchObject({ leftOut });
    expect(events.filter((event) => event.startsWith('play'))).toStrictEqual(
      played,
    );
    expect(written[0]?.record).toMatchObject({ plan: { heldOut }, leftOut });
  },
);

const ANSWERS = [makeAnswer()];
const WITH_ANSWERS = makeTrialPlay({ kind: 'played' }, { answers: ANSWERS });

test('EVL-73 EVL-77 a run that records writes the answers of each trial and replays them once', async () => {
  const { evaluationRunService, events, written } = setup({
    ends: { bell: () => WITH_ANSWERS, lamp: () => PLAYED },
    replayed: () => PLAYED,
  });

  const { trials } = await playAll(
    await evaluationRunService.playCases(ask({ trials: 1, record: true })),
  );

  expect(written.slice(0, -1)).toStrictEqual([
    { file: 'bell/1.json', record: ANSWERS },
  ]);
  expect(events.filter((event) => event.startsWith('replay'))).toStrictEqual([
    'replay bell 1',
  ]);
  expect(trials.filter((one) => 'problem' in one)).toStrictEqual([]);
});

test.each([
  { end: 'broken' as const, play: BROKEN },
  { end: 'played' as const, play: WITH_ANSWERS },
])(
  'EVL-73 a run that does not record writes no answers of a $end trial',
  async ({ play }) => {
    const { evaluationRunService, written } = setup({
      ends: { bell: () => play },
    });

    await playAll(await evaluationRunService.playCases(ask({ trials: 1 })));

    expect(written.map(({ file }) => file)).toStrictEqual([FILE]);
  },
);

test('EVL-73 EVL-77 the answers of a broken trial are written and not replayed', async () => {
  const { evaluationRunService, events, written } = setup({
    ends: {
      bell: () =>
        makeTrialPlay(
          { kind: 'broken', reason: 'deadline' },
          { answers: ANSWERS },
        ),
    },
    replayed: () => PLAYED,
  });

  await playAll(
    await evaluationRunService.playCases(ask({ trials: 1, record: true })),
  );

  expect(written.map(({ file }) => file)).toStrictEqual(['bell/1.json', FILE]);
  expect(events.filter((event) => event.startsWith('replay'))).toStrictEqual(
    [],
  );
});

test('EVL-77 a recording that does not replay is told and recorded as not replayable', async () => {
  const { evaluationRunService, written } = setup({
    ends: { bell: () => WITH_ANSWERS },
    replayed: () => BROKEN,
  });

  const { trials } = await playAll(
    await evaluationRunService.playCases(ask({ trials: 1, record: true })),
  );

  expect(trials[0]).toMatchObject({ problem: 'not replayable: deadline' });
  expect(written.map(({ file }) => file)).toStrictEqual(['bell/1.json', FILE]);
  expect(written.at(-1)?.record).toMatchObject({
    results: [{ problem: 'not replayable: deadline' }],
  });
});

test('EVL-75 a run that records is refused before a trial if a case of its plan has a recording', async () => {
  const { evaluationRunService, events } = setup({
    ends: { bell: () => PLAYED, lamp: () => PLAYED },
    // A trial that this run would not play.
    recordings: { lamp: [{ trial: 5, answers: ANSWERS }] },
  });

  const run = await evaluationRunService.playCases(ask({ record: true }));

  expect(run).toStrictEqual({
    kind: 'refused',
    refusals: ['lamp: has a recording already'],
  });
  expect(events).toStrictEqual([]);
});

test('EVL-76 no further trial begins after a recording that cannot be written, and the run is not complete', async () => {
  const { evaluationRunService, events } = setup({
    ends: { bell: () => WITH_ANSWERS },
    writeFails: new Error('EACCES'),
  });

  const { trials, conclusion } = await playAll(
    await evaluationRunService.playCases(ask({ trials: 9, record: true })),
  );

  expect(events.filter((event) => event === 'play bell')).toHaveLength(4);
  expect(trials[0]).toMatchObject({
    problem: 'recording not written: Error: EACCES',
  });
  expect(conclusion).toStrictEqual({ complete: false, partial: false });
});

test('EVL-31 EVL-35 EVL-44 EVL-49 EVL-78 EVL-79 a replay plays the recorded trials and says so in its record', async () => {
  const recording = [{ trial: 2, answers: ANSWERS }];
  const { evaluationRunService, events, written } = setup({
    ends: { bell: () => PLAYED, lamp: () => PLAYED },
    recordings: { bell: recording },
    replayed: () => PLAYED,
  });

  const run = await evaluationRunService.playCases(ask({ replay: true }));
  const { trials, conclusion } = await playAll(run);

  expect(run).toMatchObject({ unrecorded: ['lamp'] });
  expect(events.filter((event) => event.startsWith('replay'))).toStrictEqual([
    'replay bell 1',
  ]);
  expect(trials).toMatchObject([{ name: 'bell', trial: 2 }]);
  expect(conclusion).toStrictEqual({ complete: true, partial: true });
  expect(written[0]?.record).toMatchObject({
    plan: { cases: ['bell'], replay: true },
    unrecorded: ['lamp'],
    results: [{ answersDigest: sha256(ANSWERS) }],
  });
});

test.each([
  {
    otherwise: 'fails where the trial played',
    again: makeTrialPlay({ kind: 'failed', step: 1, reason: 'work_limit' }),
    problem: 'not replayable: it ends otherwise',
  },
  {
    otherwise: 'sends other requests',
    again: makeTrialPlay({ kind: 'played' }, { requests: ['b'.repeat(64)] }),
    problem: 'not replayable: it sends other requests',
  },
])(
  'EVL-77 a recording whose replay $otherwise is not replayable',
  async ({ again, problem }) => {
    const { evaluationRunService } = setup({
      ends: { bell: () => WITH_ANSWERS },
      replayed: () => again,
    });

    const { trials } = await playAll(
      await evaluationRunService.playCases(ask({ trials: 1, record: true })),
    );

    expect(trials).toMatchObject([{ problem }]);
  },
);

test('EVL-83 a replay that an interrupt cuts short is told as not tried', async () => {
  const interrupt = new AbortController();
  const { evaluationRunService } = setup({
    ends: { bell: () => WITH_ANSWERS },
    replayed: () => {
      interrupt.abort();
      return makeTrialPlay({ kind: 'broken', reason: 'interrupted' });
    },
  });

  const { trials } = await playAll(
    await evaluationRunService.playCases(
      ask({ trials: 1, record: true, interrupted: interrupt.signal }),
    ),
  );

  expect(trials).toMatchObject([{ problem: 'replay not tried: interrupted' }]);
});

test('EVL-73 the answers are written before the trial is judged', async () => {
  const play = makeTrialPlay({ kind: 'played' }, { answers: ANSWERS });
  Object.defineProperty(play, 'steps', {
    get: () => {
      throw new Error('no judge');
    },
  });
  const { evaluationRunService, written } = setup({
    ends: { bell: () => play },
    replayed: () => play,
  });
  const run = await evaluationRunService.playCases(
    ask({ trials: 1, record: true }),
  );

  await expect(playAll(run)).rejects.toThrow('no judge');

  expect(written.map(({ file }) => file)).toStrictEqual(['bell/1.json']);
});

test('EVL-76 no trial begins after a failed write, also when another ends with it', async () => {
  let plays = 0;
  const { evaluationRunService, events } = setup({
    // The first trial has nothing to write, so it ends as the write of the second fails.
    ends: { bell: () => (plays++ === 0 ? PLAYED : WITH_ANSWERS) },
    replayed: () => WITH_ANSWERS,
    writeFails: new Error('EACCES'),
    failing: 'bell/2.json',
  });

  await playAll(
    await evaluationRunService.playCases(ask({ trials: 9, record: true })),
  );

  expect(events.filter((event) => event === 'play bell')).toHaveLength(4);
});
