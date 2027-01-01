import { MODEL_CALL_STATES } from '@offscreen/model-execution/db';
import { toModelRoute } from '@offscreen/models/schemas';
import type { StartAgentTracingOptions } from '@offscreen/observability/agent-tracing';
import type { AttemptView } from '@offscreen/usage/composition';
import { STEP_KINDS, STEP_MODES } from '../db/tables/progression.table.js';
import { FAILURE_REASONS } from '../schemas/shapes.schema.js';
import type { WriterRoutes } from '../schemas/writer-routes.schema.js';
import type { BookedNames } from './attempt-trace.types.js';

type AttemptVocabulary = StartAgentTracingOptions['vocabulary'];
type AttributeRule = AttemptVocabulary[string]['attributes'][string];

const COST_BASES = {
  reported: true,
  estimated: true,
} as const satisfies Record<NonNullable<AttemptView['costBasis']>, true>;

/** Why a model stops, as the SDK names it; a supplier may say more (SP-485). */
export const STOP_REASONS = [
  'stop',
  'length',
  'content-filter',
  'tool-calls',
  'error',
];

const uuid: AttributeRule = { type: 'uuid' };
const count: AttributeRule = {
  type: 'integer',
  min: 0,
  max: Number.MAX_SAFE_INTEGER,
};
const oneOf = (values: readonly string[]): AttributeRule => ({
  type: 'enum',
  values,
});

const IDS = { 'session.id': uuid, 'offscreen.story.attempt.id': uuid };

const ATTEMPT_ATTRIBUTES = {
  ...IDS,
  'offscreen.story.step.id': uuid,
  'offscreen.story.step.kind': oneOf(STEP_KINDS),
  'offscreen.story.mode': oneOf(STEP_MODES),
  'offscreen.story.attempt.number': count,
  'offscreen.story.attempt.outcome': oneOf(['published', 'failed']),
  'offscreen.story.attempt.reason': oneOf(FAILURE_REASONS),
  'offscreen.story.model_calls': count,
  'offscreen.input.profile': uuid,
};

const MODEL_CALL_ATTRIBUTES = {
  ...IDS,
  'llm.token_count.prompt': count,
  'llm.token_count.completion': count,
  'llm.token_count.total': count,
  'llm.token_count.prompt_details.cache_read': count,
  'llm.token_count.completion_details.reasoning': count,
  'offscreen.usage.cost_microusd': count,
  'offscreen.usage.cost_basis': oneOf(Object.keys(COST_BASES)),
  'offscreen.model_call.state': oneOf(MODEL_CALL_STATES),
  'offscreen.model_call.stop_reason': oneOf([...STOP_REASONS, 'other']),
  'offscreen.model_call.ordinal': count,
  'offscreen.model_call.try': count,
};

/** The models and suppliers that the calls of these routes are booked under. */
export function listBookedNames(routes: WriterRoutes): BookedNames {
  const booked = Object.values(routes).flatMap((route) =>
    route === undefined ? [] : [toModelRoute(route)],
  );
  return {
    models: booked.map(({ item }) => item),
    suppliers: booked.map(({ provider }) => provider),
  };
}

/** All that a trace of an attempt may hold: ids, numbers and labels, and no text (SP-483). */
export function createAttemptVocabulary(
  routes: WriterRoutes,
): AttemptVocabulary {
  const { models, suppliers } = listBookedNames(routes);
  return {
    'storyteller attempt': { kind: 'AGENT', attributes: ATTEMPT_ATTRIBUTES },
    'model call': {
      kind: 'LLM',
      attributes: {
        ...MODEL_CALL_ATTRIBUTES,
        'llm.model_name': oneOf([...models, 'other']),
        'llm.provider': oneOf([...suppliers, 'other']),
      },
    },
  };
}

/** One label that its list does not know would lose the whole record, so another stands for it (SP-485). */
export function toLabel(
  known: readonly string[],
  value: string | undefined,
  standIn: string,
): string | undefined {
  return value === undefined || known.includes(value) ? value : standIn;
}
