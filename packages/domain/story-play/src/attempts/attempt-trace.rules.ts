import { TOOL_CALL_STATES } from '@offscreen/agents/db';
import {
  REFUSAL_CODES,
  TURN_CODES,
  type ToolOutcome,
} from '@offscreen/agents/turn';
import { LIBRARY_REFUSAL_CODES } from '@offscreen/library';
import { MODEL_CALL_STATES } from '@offscreen/model-execution/db';
import { toModelRoute } from '@offscreen/models/schemas';
import type { StartAgentTracingOptions } from '@offscreen/observability/agent-tracing';
import type { AttemptView } from '@offscreen/usage/composition';
import { STEP_KINDS, STEP_MODES } from '../db/tables/progression.table.js';
import { FAILURE_REASONS, TOOL_REFUSALS } from '../schemas/shapes.schema.js';
import type { WriterRoutes } from '../schemas/writer-routes.schema.js';
import type { BookedNames } from './attempt-trace.types.js';

type AttemptVocabulary = StartAgentTracingOptions['vocabulary'];
type AttributeRule = AttemptVocabulary[string]['attributes'][string];

const COST_BASES = {
  reported: true,
  estimated: true,
} as const satisfies Record<NonNullable<AttemptView['costBasis']>, true>;

const TOOL_OUTCOMES = {
  ok: true,
  recoverable: true,
  denied: true,
  failed: true,
  cancelled: true,
  unknown: true,
} as const satisfies Record<ToolOutcome['kind'], true>;

/** The tools that a turn can be given; `unknown` also stands for a name that the model made up. */
export const TOOLS = [
  'submit',
  'passage_read',
  'passage_search',
  'library_read',
  'library_list',
  'library_search',
  'library_history',
  'read_file',
  'write_file',
  'edit_file',
  'list_files',
  'delete',
  'grep',
  'move_file',
  'skill',
  'skill_read',
  'unknown',
];

/** Every code that a tool call is refused with, from those who give them; two of them share some. */
export const TOOL_CODES = [
  ...new Set([...REFUSAL_CODES, ...LIBRARY_REFUSAL_CODES, ...TOOL_REFUSALS]),
];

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
  'offscreen.story.turn.code': oneOf(TURN_CODES),
  'offscreen.story.model_calls': count,
  'offscreen.story.tool_calls': count,
  'offscreen.story.refused_calls': count,
  'offscreen.story.never_run_calls': count,
  'offscreen.input.profile': uuid,
};

const sha256: AttributeRule = { type: 'sha256' };
const flag = oneOf(['true', 'false']);
export const TOOL_CHOICES = ['auto', 'none', 'required'];
export const DATA_COLLECTIONS = ['allow', 'deny'];
export const REASONING_EFFORTS = ['none'];

/** What a call was sent with (SP-487), beside the lists that its routes give. */
const SENT_ATTRIBUTES = {
  'llm.prompt_template.version': sha256,
  'offscreen.input.turn': sha256,
  'offscreen.input.storyteller_prompt': sha256,
  'offscreen.input.profile': uuid,
  ...Object.fromEntries(
    TOOLS.map((tool) => [`offscreen.input.tool.${tool}`, sha256]),
  ),
  'offscreen.input.output': sha256,
  'offscreen.input.setting.max_tokens': count,
  'offscreen.input.setting.max_price_prompt_microusd': count,
  'offscreen.input.setting.max_price_completion_microusd': count,
  'offscreen.input.setting.max_price_request_microusd': count,
  'offscreen.input.setting.tool_choice': oneOf([...TOOL_CHOICES, 'other']),
  'offscreen.input.setting.data_collection': oneOf([
    ...DATA_COLLECTIONS,
    'other',
  ]),
  'offscreen.input.setting.reasoning': oneOf([...REASONING_EFFORTS, 'other']),
  'offscreen.input.setting.allow_fallbacks': flag,
  'offscreen.input.setting.require_parameters': flag,
  'offscreen.input.setting.zero_retention': flag,
  'offscreen.input.setting.usage_included': flag,
  'offscreen.input.setting.stream': flag,
  'offscreen.input.setting.stream_usage': flag,
};

const MODEL_CALL_ATTRIBUTES = {
  ...IDS,
  ...SENT_ATTRIBUTES,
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

const TOOL_CALL_ATTRIBUTES = {
  ...IDS,
  'tool.name': oneOf(TOOLS),
  'offscreen.tool.state': oneOf(TOOL_CALL_STATES),
  'offscreen.tool.outcome': oneOf(Object.keys(TOOL_OUTCOMES)),
  'offscreen.tool.code': oneOf([...TOOL_CODES, 'other']),
  'offscreen.tool.ordinal': count,
  'offscreen.tool.result_size': count,
};

/** The models and suppliers that the calls of these routes are booked under. */
export function listBookedNames(routes: WriterRoutes): BookedNames {
  const booked = Object.values(routes).flatMap((route) =>
    route === undefined ? [] : [toModelRoute(route)],
  );
  return {
    models: booked.map(({ item }) => item),
    suppliers: booked.map(({ provider }) => provider),
    hosts: booked.map(({ host }) => host),
  };
}

/** All that a trace of an attempt may hold: ids, numbers and labels, and no text (SP-483). */
export function createAttemptVocabulary(
  routes: WriterRoutes,
): AttemptVocabulary {
  const { models, suppliers, hosts } = listBookedNames(routes);
  return {
    'storyteller attempt': { kind: 'AGENT', attributes: ATTEMPT_ATTRIBUTES },
    'model call': {
      kind: 'LLM',
      attributes: {
        ...MODEL_CALL_ATTRIBUTES,
        'llm.model_name': oneOf([...models, 'other']),
        'llm.provider': oneOf([...suppliers, 'other']),
        'offscreen.input.model': oneOf([...models, 'other']),
        'offscreen.input.setting.host': oneOf([...hosts, 'other']),
      },
    },
    'tool call': { kind: 'TOOL', attributes: TOOL_CALL_ATTRIBUTES },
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
