// What the Worker measures beside its units' duration: the work in hand and its limit, the wait before a
// unit starts, the units it could not start, its sources and its stops.
import { MOMENT, RANGE, happened } from './work.ts';

const grouped = (by: string): string => by && ` by (${by})`;

const series = (name: string, labels: string): string =>
  `offscreen_worker_${name}{service_name="game-worker",${labels}}`;

/** A gauge as its processes report it now: one that stopped reporting a minute ago counts no more. */
const fresh = (name: string, labels: string): string =>
  `(${series(name, labels)} and (time() - timestamp(${series(name, labels)}) < 60))`;

/** The units that run now. */
export const inHand = (labels: string, by = ''): string =>
  `sum${grouped(by)} ${fresh('unit_active', labels)}`;

/** The units that may run at once. */
export const limit = (labels: string, by = ''): string =>
  `sum${grouped(by)} ${fresh('unit_limit', labels)}`;

/** How long a unit waited at most before it started, for this share of the units; nothing where none started. */
export const wait = (
  labels: string,
  quantile: string,
  by = '',
  window = MOMENT,
): string =>
  `histogram_quantile(${quantile}, sum by (le${by && `, ${by}`}) (rate(${series('unit_wait_duration_seconds_bucket', labels)}[${window}]))) >= 0`;

/** The units each second that were taken and could not be started. */
export const unstarted = (labels: string): string =>
  `sum (rate(${series('unit_unstarted_total', labels)}[${MOMENT}]))`;

/** The units within the chosen time range that were taken and could not be started. */
export const neverStarted = (labels: string, by: string): string =>
  happened(series('unit_unstarted_total', labels), by);

/** 1 while the service that hands out the units answers every process, else 0. */
export const connected = (labels: string, by: string): string =>
  `min by (${by}) ${fresh('source_connected_ratio', labels)}`;

// A process notes its stop once, as it ends: its series then has one value and never grows, so the
// value itself is read, where a rate would see no increase.
const noted = (name: string, labels: string): string =>
  `last_over_time(${series(name, labels)}[${RANGE}])`;

/** The processes that stopped within the time range. */
export const stops = (labels: string, by: string): string =>
  `sum by (${by}) (${noted('drain_duration_seconds_count', labels)})`;

/** How long 95 of a hundred of those stops took at most. */
export const stopDuration = (labels: string, by: string): string =>
  `histogram_quantile(0.95, sum by (le, ${by}) (${noted('drain_duration_seconds_bucket', labels)})) >= 0`;

/** The units those stops cut off. */
export const cutOff = (labels: string, by: string): string =>
  `sum by (${by}) (${noted('drain_units_stopped_total', labels)})`;
