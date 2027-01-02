import { parseArgs } from 'node:util';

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

/** How the end of a trial is told (EVL-58). */
export function toTrialLine(name: string, end: TrialEnd): string {
  switch (end.kind) {
    case 'played':
      return `${name}: played`;
    case 'failed':
      return `${name}: failed at step ${String(end.step)}: ${end.reason}`;
    case 'broken':
      return `${name}: broken: ${end.reason}`;
  }
}
