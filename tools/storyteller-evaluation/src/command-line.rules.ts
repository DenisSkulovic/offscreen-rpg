import { parseArgs } from 'node:util';

import type { PlayedTrial } from './run/run.types.js';
import type { TrialEnd } from './trial/trial.types.js';

export type CommandLine =
  | { readonly kind: 'check' }
  /** The cases to play; none named is every case. */
  | { readonly kind: 'play'; readonly names: readonly string[] }
  | { readonly kind: 'refused' };

/** What the command is asked for; anything unknown refuses it (EVL-42). */
export function readCommandLine(args: readonly string[]): CommandLine {
  if (args.length === 1 && args[0] === 'check') {
    return { kind: 'check' };
  }
  try {
    const { values } = parseArgs({
      args: [...args],
      options: { case: { type: 'string', multiple: true } },
    });
    return { kind: 'play', names: values.case ?? [] };
  } catch {
    // An unknown option, a word without an option, or `--case` without its name.
    return { kind: 'refused' };
  }
}

/** How a trial is told, with a line for each expectation that it missed (EVL-58, EVL-64). */
export function toTrialLine({ name, end, missed }: PlayedTrial): string {
  return [
    `${name}: ${toEndText(end)}`,
    ...missed.map(
      ({ number, target, operator }) =>
        `${name}: missed expectation ${String(number)} (${target} ${operator})`,
    ),
  ].join('\n');
}

/** A trial that was not played to its end, or missed an expectation, fails the command (EVL-36, EVL-64). */
export function failsCommand({ end, missed }: PlayedTrial): boolean {
  return end.kind !== 'played' || missed.length > 0;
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
