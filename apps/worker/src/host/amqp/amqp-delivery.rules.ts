import type { UnitEnd } from '../observation/unit.types.js';

/** The delivery limit of the broker's policy: a message is delivered once more than that (MQ-7). */
const DELIVERY_LIMIT = 5;

/** Which delivery this is, from the count that a replicated queue writes on a redelivery. */
export function readAttempt(
  headers: Readonly<Record<string, unknown>> = {},
): number {
  const earlier = headers['x-delivery-count'];
  return typeof earlier === 'number' ? earlier + 1 : 1;
}

/** What a unit that did not complete ends as: offered again, or dropped by the broker. */
export function decideFailedDelivery(
  attempt: number,
  isStopped: boolean,
): UnitEnd {
  return {
    outcome:
      !isStopped && attempt > DELIVERY_LIMIT ? 'dead_lettered' : 'retried',
    drainStopped: isStopped,
  };
}
