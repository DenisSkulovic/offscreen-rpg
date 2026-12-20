import type { ImageGenerator } from '@offscreen/images';

/** SP-218: every illustration is this size, so its quote is the same for every passage. */
export const ILLUSTRATION_SIZE = { width: 1024, height: 768 } as const;

/** SP-218: how long one illustration job may run. */
export const ILLUSTRATION_DEADLINE_MS = 10 * 60_000;

/** A job is sent only while at least this much of its deadline is left (SP-218). */
export const ILLUSTRATION_SEND_MARGIN_MS = 2 * 60_000;

/** SP-208: the maximum an illustration request must echo, in Microusd. The quote does not depend on the prompt. */
export function illustrationQuote(generator: ImageGenerator): bigint {
  return generator.prepare({ prompt: 'quote', ...ILLUSTRATION_SIZE })
    .quoteMicrousd;
}

/** The execution and the Workflow id one job runs under: stable across Workflow runs, because a job is never resent. */
export const executionOf = (illustrationId: string): string =>
  `illustration/${illustrationId}`;
