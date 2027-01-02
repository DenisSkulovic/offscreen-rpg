import { parseArgs } from 'node:util';

import { TRIALS } from './run/run-plan.rules.js';
import type { Conclusion, PlayedTrial } from './run/run.types.js';
import type { TrialEnd } from './trial/trial.types.js';

export type CommandLine =
  | { readonly kind: 'check' }
  | {
      readonly kind: 'play';
      /** The cases to play; none named is every case. */
      readonly names: readonly string[];
      readonly heldOut: boolean;
      readonly trials: number;
      /** Whether the recorded trials are replayed (EVL-78). */
      readonly replay: boolean;
      /** The file of the record, where one was named. */
      readonly out?: string;
    }
  | { readonly kind: 'refused' };

/** What the command is asked for; anything unknown refuses it (EVL-42). */
export function readCommandLine(args: readonly string[]): CommandLine {
  if (args.length === 1 && args[0] === 'check') {
    return { kind: 'check' };
  }
  try {
    const { values } = parseArgs({
      args: [...args],
      options: {
        case: { type: 'string', multiple: true },
        'held-out': { type: 'boolean' },
        trials: { type: 'string' },
        out: { type: 'string' },
        replay: { type: 'boolean' },
      },
    });
    const { trials = String(TRIALS), out, replay = false } = values;
    return areTrialsAllowed(values.trials, replay)
      ? {
          kind: 'play',
          names: values.case ?? [],
          heldOut: values['held-out'] ?? false,
          trials: Number(trials),
          replay,
          ...(out !== undefined && { out }),
        }
      : { kind: 'refused' };
  } catch {
    // An unknown option, a word without an option, or an option without its value.
    return { kind: 'refused' };
  }
}

/** A number from 1, or none; a replay plays the recorded trials and takes none (EVL-61, EVL-78). */
function areTrialsAllowed(
  trials: string | undefined,
  replay: boolean,
): boolean {
  return trials === undefined || (!replay && /^[1-9]\d*$/u.test(trials));
}

/** What is told of the held-out cases that a run does not play, if there are any (EVL-52). */
export function toLeftOutLine(leftOut: readonly string[]): string | undefined {
  return leftOut.length === 0
    ? undefined
    : `left out, held out: ${leftOut.join(', ')}`;
}

/** What is told of the cases that a replay has no recording for, if there are any (EVL-79). */
export function toUnrecordedLine(
  unrecorded: readonly string[],
): string | undefined {
  return unrecorded.length === 0
    ? undefined
    : `no recording: ${unrecorded.join(', ')}`;
}

/** How a trial is told, with a line for each expectation that it missed (EVL-58, EVL-64, EVL-71). */
export function toTrialLine({
  name,
  trial,
  end,
  missed,
  problem,
}: PlayedTrial): string {
  const subject = `${name} (trial ${String(trial)})`;
  return [
    `${subject}: ${toEndText(end)}`,
    ...missed.map(
      ({ number, target, operator, reason }) =>
        `${subject}: missed expectation ${String(number)} (${target} ${operator}): ${reason}`,
    ),
    ...(problem === undefined ? [] : [`${subject}: ${problem}`]),
  ].join('\n');
}

/** A trial not played to its end, with a missed expectation or a bad recording, fails the command (EVL-36, EVL-64, EVL-76, EVL-77). */
export function failsCommand({ end, missed, problem }: PlayedTrial): boolean {
  return end.kind !== 'played' || missed.length > 0 || problem !== undefined;
}

/** Where the record is and how much of the run it holds; an incomplete run fails (EVL-35, EVL-64). */
export function toRecordOutcome(
  file: string,
  { complete, partial }: Conclusion,
): { readonly line: string; readonly fails: boolean } {
  const marks = [complete ? 'complete' : 'incomplete'];
  if (partial) {
    marks.push('partial');
  }
  return {
    line: `record: ${file} (${marks.join(', ')})`,
    fails: !complete,
  };
}

function toEndText(end: TrialEnd): string {
  switch (end.kind) {
    case 'played':
      return 'played';
    case 'failed':
      return `failed at step ${String(end.step)}: ${end.reason}`;
    case 'broken':
      return `broken: ${end.reason}`;
  }
}
