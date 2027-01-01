// What the programs depend on, as they measure their own calls to it, and the caches in their memory.
import { type Judged, type Measured, MOMENT, happened } from './work.ts';

/** The filter by which every query keeps to the programs and processes chosen at the top. */
const CHOSEN = 'job=~"${job:regex}",instance=~"${instance:regex}"';

/** A dependency of which a program measures each call. */
export interface Called extends Measured {
  readonly title: string;
  /** What a call to it is named, one and several. */
  readonly call: string;
  readonly calls: string;
  /** The longest duration that its histogram tells apart, in words. */
  readonly longest: string;
}

/** A dependency of which a program also notes how each call ended and what was called. */
export interface Dependency extends Called, Judged {
  /** The label that says how a call ended, and the one that says what was called. */
  readonly outcome: string;
  readonly operation: string;
  /** What a failure is, in words. */
  readonly failure: string;
}

/** Each statement counts, and its client cannot tell a failed one from another. */
export const POSTGRES: Called = {
  title: 'PostgreSQL',
  call: 'query',
  calls: 'queries',
  histogram: 'db_client_operation_duration_seconds',
  from: CHOSEN,
  counted: 'db_system_name="postgresql"',
  longest: '10 s',
};

const dependency = (
  of: Omit<Dependency, 'from' | 'counted' | 'failed' | 'call' | 'calls'> & {
    readonly call?: string;
    /** The labels that choose what counts as a call, where not every measurement is one. */
    readonly counted?: string;
    /** The outcomes that are no failure of the dependency, as a regular expression. */
    readonly fine: string;
  },
): Dependency => ({
  call: 'call',
  ...of,
  calls: `${of.call ?? 'call'}s`,
  from: CHOSEN,
  counted: of.counted ?? `${of.outcome}!=""`,
  failed: `${of.outcome}!~"${of.fine}"`,
});

export const DEPENDENCIES: readonly Dependency[] = [
  dependency({
    title: 'Redis',
    call: 'command',
    histogram: 'offscreen_redis_command_duration_seconds',
    outcome: 'offscreen_redis_outcome',
    operation: 'offscreen_redis_command',
    fine: 'completed',
    failure: 'timed out, was refused by Redis or found it unavailable',
    longest: '1 s',
  }),
  dependency({
    title: 'Object storage',
    histogram: 'offscreen_object_storage_operation_duration_seconds',
    outcome: 'offscreen_object_storage_outcome',
    operation: 'offscreen_object_storage_operation',
    fine: 'completed|cancelled|missing',
    failure:
      'found the storage unavailable, or was refused as too large or badly named; an object that is missing and a call that its caller gave up do not count',
    longest: '30 s',
  }),
  dependency({
    title: 'Temporal',
    call: 'start',
    histogram: 'offscreen_temporal_workflow_start_duration_seconds',
    outcome: 'offscreen_temporal_outcome',
    operation: 'offscreen_temporal_workflow_type',
    fine: 'completed|already_started',
    failure:
      'timed out, found Temporal unavailable, was refused or failed otherwise; a Workflow that runs already does not count',
    longest: '30 s',
  }),
  dependency({
    title: 'Stripe',
    histogram: 'offscreen_billing_stripe_operation_duration_seconds',
    outcome: 'offscreen_billing_stripe_outcome',
    operation: 'offscreen_billing_stripe_operation',
    fine: 'completed',
    failure:
      'got no answer, was limited, refused or in conflict, met a server error of Stripe, or asked for what is missing',
    longest: '60 s',
  }),
  // A run that answers from its record or is never sent is no call to the supplier.
  dependency({
    title: 'Model supplier',
    histogram: 'gen_ai_client_operation_duration_seconds',
    counted: 'offscreen_model_call_dispatch="sent"',
    outcome: 'offscreen_model_call_outcome',
    operation: 'gen_ai_request_model',
    fine: 'accepted|released',
    failure:
      'failed, threw, or is held because its charge or its result is unresolved',
    longest: '300 s',
  }),
];

const grouped = (by: string): string => by && ` by (${by})`;

const cache = (name: string, labels = ''): string =>
  `offscreen_cache_${name}{${CHOSEN}${labels && `,${labels}`}}`;

const HIT = 'offscreen_cache_outcome="hit"';

/** The requests to a cache each second. */
export const cacheRequests = (by: string, window: string): string =>
  `sum${grouped(by)} (rate(${cache('requests_total')}[${window}]))`;

/** The share of the requests that the cache answered, in percent; nothing where none was made. */
export function answeredShare(by: string): string {
  const all = cacheRequests(by, MOMENT);
  return `100 * (sum${grouped(by)} (rate(${cache('requests_total', HIT)}[${MOMENT}])) or 0 * ${all}) / (${all} > 0)`;
}

/** The same share of the requests counted within the chosen time range. */
export function answeredShareInRange(by: string): string {
  const all = happened(cache('requests_total'), by);
  return `100 * (${happened(cache('requests_total', HIT), by)} or 0 * ${all}) / (${all} > 0)`;
}

/** How long 95 of a hundred loads of a missing value took at most; nothing where none was loaded. */
export const loadDuration = (by: string, window: string): string =>
  `histogram_quantile(0.95, sum by (le, ${by}) (rate(${cache('load_duration_seconds_bucket')}[${window}]))) >= 0`;

/** The entries each second that were pushed out before they expired, to make room. */
export const pushedOut = (by: string): string =>
  `sum${grouped(by)} (rate(${cache('evictions_total')}[${MOMENT}]))`;

/** How many entries were pushed out within the chosen time range. */
export const pushedOutInRange = (by: string): string =>
  happened(cache('evictions_total'), by);
