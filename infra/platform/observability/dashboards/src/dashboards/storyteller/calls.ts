// Rows of the Storyteller dashboard: its model calls by outcome and by model, their tokens and their known cost.
import { curve } from '../../builders/curve.ts';
import type { Row } from '../../builders/page.ts';
import { table } from '../../builders/table.ts';
import {
  CALLS,
  cost,
  costInRange,
  tokens,
  tokensInRange,
} from '../../metrics/storyteller.ts';
import {
  PERCENTILES,
  RANGE,
  STORYTELLER,
  count,
  duration,
  failedShare,
  failedShareInRange,
  rate,
} from '../../metrics/work.ts';

const MODEL = 'gen_ai_request_model';
const OUTCOME = 'offscreen_model_call_outcome';

const RUN =
  'A run of a model call is counted whether or not it was sent: one that answers from its record or is refused before it is sent counts too.';

export const calls: Row = {
  title: 'Model calls',
  panels: [
    curve({
      title: 'Model calls by outcome',
      description: `The runs of model calls each second, by how they ended: accepted, failed, released (proven unsent, so it may be sent again), held (its charge or its result is unresolved) or error (it threw). ${RUN}`,
      unit: 'ops',
      width: 8,
      min: 0,
      many: true,
      queries: [
        { expr: rate(CALLS, CALLS.counted, OUTCOME), legend: `{{${OUTCOME}}}` },
      ],
    }),
    curve({
      title: 'Failed model calls',
      traces: STORYTELLER.name,
      description:
        'The share of the runs that failed, were held or threw. A rise for one model points to that model or its supplier: see Dependencies, under cause at the top. The first failure of a kind in a process shows no rise; the table by model counts it.',
      unit: 'percent',
      width: 8,
      min: 0,
      max: 100,
      failures: true,
      queries: [{ expr: failedShare(CALLS), legend: 'failed' }],
    }),
    curve({
      title: 'Model call duration',
      traces: STORYTELLER.name,
      description:
        'How long a run of a model call took: the median, the 95th and the 99th percentile, estimated from the buckets of a histogram. Anything above 5 minutes reads as 5 minutes. Most of an attempt is this time; a rise here is a rise there.',
      unit: 's',
      width: 8,
      min: 0,
      queries: PERCENTILES.map(([legend, quantile]) => ({
        expr: duration(CALLS, quantile),
        legend,
      })),
    }),
    table({
      title: 'Model calls by model',
      description:
        'Each model over the chosen time range: how many runs ended, the share that failed, the duration that 95 of a hundred stayed under, the tokens that replies reported in and out, and the known cost in US dollars. Sort by a column to find the model that fails, is slow or costs most.',
      height: 8,
      columns: [
        {
          name: 'Calls',
          unit: 'short',
          expr: `${count(CALLS, CALLS.counted, MODEL)} > 0`,
        },
        {
          name: 'Failed',
          unit: 'percent',
          failures: true,
          expr: failedShareInRange(CALLS, MODEL),
        },
        {
          name: 'Duration p95',
          unit: 's',
          expr: duration(CALLS, '0.95', MODEL, RANGE),
        },
        {
          name: 'Tokens in',
          unit: 'short',
          expr: tokensInRange('input', MODEL),
        },
        {
          name: 'Tokens out',
          unit: 'short',
          expr: tokensInRange('output', MODEL),
        },
        { name: 'Known cost', unit: 'currencyUSD', expr: costInRange(MODEL) },
      ],
    }),
  ],
};

export const spending: Row = {
  title: 'Tokens and cost',
  panels: [
    curve({
      title: 'Tokens in and out',
      description:
        'The tokens each second that the replies of the supplier reported: those sent to the model (input) and those it wrote (output). A reply that reports none adds none. Input that grows with every step of an attempt is normal: the context grows.',
      unit: 'short',
      min: 0,
      queries: [
        { expr: tokens('gen_ai_token_type'), legend: '{{gen_ai_token_type}}' },
      ],
    }),
    curve({
      title: 'Known cost',
      description:
        'What the model calls cost in US dollars for each hour, by model, at the rate of each moment. Only the cost that a call stated when it ended: what is settled or corrected later is not here, and the ledger of Usage holds the truth. A rise without more attempts means dearer calls: compare the tokens.',
      unit: 'currencyUSD',
      min: 0,
      many: true,
      queries: [{ expr: cost(MODEL), legend: `{{${MODEL}}}` }],
    }),
  ],
};
