import type { ImageJobConsumer } from '@offscreen/image-jobs';
import { toModelRoute } from '@offscreen/models/schemas';
import type { StoredOffer } from '../offers/offer.types.js';
import type { Illustration } from '../schemas/illustration.schema.js';
import type {
  DescribingRoute,
  PassagePicture,
  PictureState,
} from './illustration.types.js';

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

/** The newest illustration of an offer. */
export interface Attempt {
  readonly offer: number;
  readonly id: string;
  readonly jobId: string;
  readonly state: string;
  readonly createdAt: string;
}

/** IL-28: whether an illustration holds its offer; a failed one does not. */
export const isLive = ({ state }: Attempt): boolean => state !== 'failed';

/** IL-33, IL-34, IL-39, IL-49: the pictures of a passage's offers, in the order of the text. */
export function toPassagePictures(
  offers: readonly StoredOffer[],
  attempts: readonly Attempt[],
  at: { readonly canBeDrawn: boolean; readonly now: Date },
): PassagePicture[] {
  const behind = Number.MAX_SAFE_INTEGER;
  return offers
    .toSorted(
      (a, b) =>
        (a.place ?? behind) - (b.place ?? behind) || a.number - b.number,
    )
    .map((offer) => {
      const latest = attempts.find((one) => one.offer === offer.number);
      const shown = {
        number: offer.number,
        ...(offer.place !== null && { place: offer.place }),
        shape: offer.shape ?? 'landscape',
        ...(offer.title !== null && { title: offer.title }),
        ...(offer.description !== null && { description: offer.description }),
        canAsk:
          at.canBeDrawn && offer.prompt !== null && !(latest && isLive(latest)),
      };
      return { ...shown, ...toOfferState(latest, at.now) };
    });
}

function toOfferState(latest: Attempt | undefined, now: Date): PictureState {
  if (latest === undefined) {
    return { state: 'offered' };
  }
  const { id: attempt, state, createdAt } = latest;
  if (state === 'pending') {
    // The database's clock and the server's may differ by a little.
    const askedMsAgo = Math.max(0, now.getTime() - Date.parse(createdAt));
    return { state: 'pending', attempt, askedMsAgo };
  }
  return {
    state: state === 'shown' ? 'shown' : 'failed',
    attempt,
  };
}
