// The vocabulary and records of the agent tracing specs.
import type {
  MetadataRecord,
  TraceVocabulary,
} from '../../src/agent-tracing/agent-tracing.types.js';

export const VOCABULARY: TraceVocabulary = {
  'demo.step': {
    kind: 'LLM',
    attributes: {
      'session.id': { type: 'uuid' },
      'demo.outcome': { type: 'enum', values: ['ok', 'failed'] },
      'demo.count': { type: 'integer', min: 0, max: 100 },
      'demo.cost': { type: 'decimal' },
      'demo.digest': { type: 'sha256' },
    },
  },
  'demo.other': {
    kind: 'CHAIN',
    attributes: { 'session.id': { type: 'uuid' } },
  },
};

export const SESSION_ID = '01890a5d-ac96-774b-bcce-b302099a8057';

export const DIGEST = '0123456789abcdef'.repeat(4);

/** A record the demo vocabulary admits, unless changed. */
export function step(
  attributes: MetadataRecord['attributes'] = {},
  overrides: Partial<Omit<MetadataRecord, 'children'>> = {},
): Omit<MetadataRecord, 'children'> {
  return {
    name: 'demo.step',
    startedAtMs: 1_700_000_000_000,
    endedAtMs: 1_700_000_000_005,
    failed: false,
    attributes: {
      'session.id': SESSION_ID,
      'demo.outcome': 'ok',
      'demo.count': 3,
      'demo.cost': '0.0125',
      ...attributes,
    },
    ...overrides,
  };
}
