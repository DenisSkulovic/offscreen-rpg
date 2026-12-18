// The Storyteller's trace vocabulary: every span name, attribute key and string value an Activity
// trace may carry. The Worker hands it to the metadata tracer, which drops anything else whole.

const COMMON = {
  'offscreen.attempt_id': { type: 'uuid' },
  'session.id': { type: 'uuid' },
  'offscreen.step_ordinal': { type: 'integer', min: 1, max: 2_147_483_647 },
  'offscreen.try': { type: 'integer', min: 1, max: 2_147_483_647 },
  'offscreen.outcome': {
    type: 'enum',
    values: [
      'answer',
      'proposals',
      'ok',
      'refused',
      'failed',
      'unknown',
      'cancelled',
      'recoverable',
      'denied',
      'bound',
      'held',
      'sealed',
      'published',
      'failed_known',
      'completed',
    ],
  },
  'tool.name': {
    type: 'enum',
    values: [
      'read_file',
      'write_file',
      'edit_file',
      'list_files',
      'delete',
      'move_file',
      'list_changes',
      'discard_change',
      'grep',
      'search_documents',
      'document_history',
      'submit_proposal',
      'skill',
      'skill_read',
    ],
  },
  'offscreen.hold_reason': {
    type: 'enum',
    values: [
      'unsettled_attempt',
      'open_incident',
      'finance_not_cleared',
      'unresolved_tool_effect',
    ],
  },
} as const;

const TOKEN_COUNT = {
  type: 'integer',
  min: 0,
  max: Number.MAX_SAFE_INTEGER,
} as const;

/** Span names with their OpenInference kind and attributes. `modelNames` are the configured routes' models. */
export function storyTraceVocabulary(modelNames: readonly string[]) {
  const chain = { kind: 'CHAIN', attributes: COMMON } as const;
  const tool = { kind: 'TOOL', attributes: COMMON } as const;
  return {
    'story.bind': chain,
    'story.generate': {
      kind: 'LLM',
      attributes: {
        ...COMMON,
        'llm.model_name': { type: 'enum', values: modelNames },
        'llm.token_count.prompt': TOKEN_COUNT,
        'llm.token_count.completion': TOKEN_COUNT,
        'offscreen.transport': { type: 'enum', values: ['scripted', 'live'] },
        'offscreen.dispatch': {
          type: 'enum',
          values: ['not_sent', 'sent', 'unknown'],
        },
        'offscreen.settlement': {
          type: 'enum',
          values: [
            'compatible',
            'held',
            'unresolved',
            'refused',
            'unacknowledged',
          ],
        },
        'offscreen.cost_usd': { type: 'decimal' },
        'offscreen.coverage': { type: 'enum', values: ['partial', 'observed'] },
      },
    },
    'story.tool': tool,
    'story.seal': tool,
    'story.close': chain,
    'story.publish': chain,
    'story.recover': chain,
    'story.release': chain,
    'story.abandon': chain,
    'story.opening': chain,
    'story.reconcile': chain,
  } as const;
}
