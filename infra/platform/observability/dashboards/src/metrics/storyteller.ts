// What the Storyteller measures beside its attempts: its model calls, their tokens and their known cost.
import {
  type Judged,
  MOMENT,
  STORYTELLER,
  type Work,
  happened,
} from './work.ts';

/** The filter by which every query keeps to the processes chosen at the top. */
const CHOSEN = 'instance=~"${instance:regex}"';

const FROM = `${STORYTELLER.from},${CHOSEN}`;

/** The attempts of the chosen processes. */
export const ATTEMPTS: Work = { ...STORYTELLER, from: FROM };

/** Every run of a model call, whether or not it was sent; held means that its charge or result is unresolved. */
export const CALLS: Judged = {
  histogram: 'gen_ai_client_operation_duration_seconds',
  from: FROM,
  counted: 'offscreen_model_call_outcome!=""',
  failed: 'offscreen_model_call_outcome=~"failed|held|error"',
};

const TOKENS = 'gen_ai_client_token_usage_sum';
const COST = 'offscreen_model_call_cost_sum';

/** The tokens each second that replies reported. */
export const tokens = (by: string): string =>
  `sum by (${by}) (rate(${TOKENS}{${FROM}}[${MOMENT}]))`;

/** The tokens of one kind, `input` or `output`, that replies reported within the chosen time range. */
export const tokensInRange = (type: string, by: string): string =>
  happened(`${TOKENS}{${FROM},gen_ai_token_type="${type}"}`, by);

/** The known cost in US dollars for each hour, at the rate of now. */
export const cost = (by = ''): string =>
  `3600 * sum${by && ` by (${by})`} (rate(${COST}{${FROM}}[${MOMENT}]))`;

/** The known cost in US dollars within the chosen time range. */
export const costInRange = (by: string): string =>
  happened(`${COST}{${FROM}}`, by);
