// What the Worker measures beside its units' duration: the work in hand and its limit, the wait before a
// unit starts, the units it could not start, its sources and its stops.
import { MOMENT, RANGE } from './work.ts';

const grouped = (by: string): string => by && ` by (${by})`;

const series = (name: string, labels: string): string =>
  `offscreen_worker_${name}{service_name="game-worker",${labels}}`;

/** The units that run now. */
export const inHand = (labels: string, by = ''): string =>
  `sum${grouped(by)} (${series('unit_active', labels)})`;

/** The units that may run at once. */
export const limit = (labels: string, by = ''): string =>
  `sum${grouped(by)} (${series('unit_limit', labels)})`;

/** How long a unit waited at most before it started, for this share of the units; nothing where none started. */
export const wait = (
  labels: string,
  quantile: string,
  by = '',
  window = MOMENT,
): string =>
  `histogram_quantile(${quantile}, sum by (le${by && `, ${by}`}) (rate(${series('unit_wait_duration_seconds_bucket', labels)}[${window}]))) >= 0`;

/** The units each second that were taken and could not be started. */
export const unstarted = (labels: string, by = '', window = MOMENT): string =>
  `sum${grouped(by)} (rate(${series('unit_unstarted_total', labels)}[${window}]))`;

/** 1 while the service that hands out the units answers every process, else 0. */
export const connected = (labels: string, by: string): string =>
  `min by (${by}) (${series('source_connected_ratio', labels)})`;

/** The processes in each state of their source. */
export const state = (labels: string, by: string): string =>
  `sum by (${by}, offscreen_worker_source_state) (${series('source_state_ratio', labels)})`;

/** The stops within the time range, how long 95 of a hundred took at most, and the units they cut off. */
export const stops = (labels: string, by: string): string =>
  `sum by (${by}) (increase(${series('drain_duration_seconds_count', labels)}[${RANGE}]))`;

export const stopDuration = (labels: string, by: string): string =>
  `histogram_quantile(0.95, sum by (le, ${by}) (increase(${series('drain_duration_seconds_bucket', labels)}[${RANGE}]))) >= 0`;

export const cutOff = (labels: string, by: string): string =>
  `sum by (${by}) (increase(${series('drain_units_stopped_total', labels)}[${RANGE}]))`;
