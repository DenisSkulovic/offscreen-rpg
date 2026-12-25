// The caller of the agent tracing tests.
import { startAgentTracing } from '../src/agent-tracing/agent-tracing.module.js';
import type { StartAgentTracingOptions } from '../src/agent-tracing/agent-tracing.module.js';
import { VOCABULARY } from './fixtures/agent-tracing.js';

export const KEY = 'test-key-canary';

/** A tracer of the demo vocabulary, and the diagnostics it reported. */
export function start(
  endpoint: string,
  options: Partial<StartAgentTracingOptions> = {},
) {
  const diagnostics: string[] = [];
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
