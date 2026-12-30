import type { ImageJobConsumer } from '@offscreen/image-jobs';
import { toModelRoute } from '@offscreen/models/schemas';
import type { Illustration } from '../schemas/illustration.schema.js';
import type { DescribingRoute } from './illustration.types.js';

/** The key under which these image jobs are opened and listed (IMJ-1, IMJ-64). */
export const ILLUSTRATION_CONSUMER = 'story-illustration';

/** The amount of a description on the mode's writer route; none without a cap above zero (IL-2, IL-4). */
export function toDescriptionAllocation(route: DescribingRoute | undefined) {
  const cap = BigInt(route?.capMicrousd.illustration ?? '0');
  if (route === undefined || cap === 0n) {
    return undefined;
  }
  const { source, provider, item } = toModelRoute(route);
  return { source, provider, item, maxMicrousd: cap };
}

/** How an image job ended, as its consumer is told. */
export type JobOutcome = Parameters<ImageJobConsumer['finish']>[2];

/** What the end of a job makes of the illustration (IL-9, IL-10). */
export const toEnded = (outcome: JobOutcome) => ({
  state:
    outcome.kind === 'delivered' ? ('shown' as const) : ('failed' as const),
  failure: outcome.kind === 'failed' ? outcome.reason : null,
});

/** A pending or shown illustration, as it is seen. */
export function toProgress(
  row:
    { state: string; width: number | null; height: number | null } | undefined,
): Illustration | undefined {
  if (row?.state === 'pending') {
    return { state: 'pending' };
  }
  return row?.state === 'shown' && row.width !== null && row.height !== null
    ? { state: 'shown', width: row.width, height: row.height }
    : undefined;
}
