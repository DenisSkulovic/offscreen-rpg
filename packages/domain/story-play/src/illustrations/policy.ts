import type { ImageGenerator } from '@offscreen/images';

/** SP-220: every illustration is this size, so its quote is the same for every passage. */
export const ILLUSTRATION_SIZE = { width: 1024, height: 768 } as const;

/** SP-220: how long one illustration job may run. */
export const ILLUSTRATION_DEADLINE_MS = 10 * 60_000;

/** A job is sent only while at least this much of its deadline is left (SP-220). */
export const ILLUSTRATION_SEND_MARGIN_MS = 2 * 60_000;

/** SP-210: the maximum an illustration request must echo, in Microusd. The quote does not depend on the prompt. */
export function illustrationQuote(generator: ImageGenerator): bigint {
  return generator.prepare({ prompt: 'quote', ...ILLUSTRATION_SIZE })
    .quoteMicrousd;
}

/** The execution and the Workflow id one job runs under: stable across Workflow runs, because a job is never resent. */
export const executionOf = (illustrationId: string): string =>
  `illustration/${illustrationId}`;

/** Where a job's image is stored: one key per illustration, so a repeat finds its own bytes (SP-216). */
export const objectKeyOf = (illustrationId: string): string =>
  `illustrations/${illustrationId}`;

/** SP-218: the most of one recovery pass that disposal of erased illustrations may take. */
export const DISPOSAL_BUDGET_MS = 30_000;
