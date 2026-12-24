import type { InspectionSteps } from '@offscreen/story-play/schemas';
import { listAttempts, isSettled } from './attempts';

const POLL_RUNNING_MS = 2_000;
const POLL_OTHER_MS = 15_000;
const POLL_MAX_MS = 30_000;

/** How long until the next read while there is no live stream, backing off on failures (SWB-9). */
export function pollInterval(
  steps: InspectionSteps | undefined,
  failures: number,
): number {
  const latest = steps && listAttempts(steps).at(-1);
  const base =
    latest && !isSettled(latest.attempt) ? POLL_RUNNING_MS : POLL_OTHER_MS;
  return Math.min(base * 2 ** failures, POLL_MAX_MS);
}
