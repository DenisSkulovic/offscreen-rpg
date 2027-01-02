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
      },
    });
    const { trials = String(TRIALS), out } = values;
    return /^[1-9]\d*$/u.test(trials)
      ? {
          kind: 'play',
          names: values.case ?? [],
          heldOut: values['held-out'] ?? false,
          trials: Number(trials),
          ...(out !== undefined && { out }),
        }
      : { kind: 'refused' };
  } catch {
    // An unknown option, a word without an option, or an option without its value.
    return { kind: 'refused' };
  }
}

/** What is told of the held-out cases that a run does not play, if there are any (EVL-52). */
export function toLeftOutLine(leftOut: readonly string[]): string | undefined {
  return leftOut.length === 0
    ? undefined
    : `left out, held out: ${leftOut.join(', ')}`;
}

/** How a trial is told, with a line for each expectation that it missed (EVL-58, EVL-64, EVL-71). */
export function toTrialLine({ name, trial, end, missed }: PlayedTrial): string {
  const subject = `${name} (trial ${String(trial)})`;
  return [
    `${subject}: ${toEndText(end)}`,
    ...missed.map(
      ({ number, target, operator, reason }) =>
        `${subject}: missed expectation ${String(number)} (${target} ${operator}): ${reason}`,
    ),
  ].join('\n');
}

/** A trial that was not played to its end, or missed an expectation, fails the command (EVL-36, EVL-64). */
export function failsCommand({ end, missed }: PlayedTrial): boolean {
  return end.kind !== 'played' || missed.length > 0;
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
