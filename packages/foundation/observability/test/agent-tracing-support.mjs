// The caller and vocabulary of the agent tracing tests.
import { randomUUID } from 'node:crypto';
import { startAgentTracing } from '../dist/agent-tracing/agent-tracing.module.js';

export const KEY = 'test-key-canary';
const VOCABULARY = {
  'demo.step': {
    kind: 'LLM',
    attributes: {
      'session.id': { type: 'uuid' },
      'demo.outcome': { type: 'enum', values: ['ok', 'failed'] },
      'demo.count': { type: 'integer', min: 0, max: 100 },
      'demo.cost': { type: 'decimal' },
    },
  },
  'demo.other': {
    kind: 'CHAIN',
    attributes: { 'session.id': { type: 'uuid' } },
  },
};

/** A tracer of the demo vocabulary, and the diagnostics it reported. */
export function start(endpoint, options = {}) {
  const diagnostics = [];
  const tracing = startAgentTracing({
    endpoint,
    apiKey: KEY,
    serviceName: 'probe-worker',
    projectName: 'probe-project',
    vocabulary: VOCABULARY,
    onDiagnostic: (code) => diagnostics.push(code),
    ...options,
  });
  return { tracing, diagnostics };
}

/** A record the demo vocabulary admits, unless changed. */
export function step(attributes = {}, overrides = {}) {
  return {
    name: 'demo.step',
    startedAtMs: Date.now() - 5,
    endedAtMs: Date.now(),
    failed: false,
    attributes: {
      'session.id': randomUUID(),
      'demo.outcome': 'ok',
      'demo.count': 3,
      'demo.cost': '0.0125',
      ...attributes,
    },
    ...overrides,
  };
}
