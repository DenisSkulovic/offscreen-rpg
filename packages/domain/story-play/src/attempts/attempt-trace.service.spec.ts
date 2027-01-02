// Specification: the trace of an ended attempt is made of what Model Execution and Agents hold of it (SP-481),
// and the real tracer takes it whole, whatever labels it meets (SP-485).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { startAgentTracing } from '@offscreen/observability/agent-tracing';
import {
  endedRecords,
  modelCallRow,
  toolCallRow,
  usageAttempt,
} from '../../test/fixtures/ended-attempt.js';
import {
  ATTEMPT,
  OPERATION,
  STORY,
} from '../../test/fixtures/illustration-fixtures.js';
import { routes } from '../../test/fixtures/illustration-config.js';
import type { AttemptRecord } from '../story/attempt-end.types.js';
import { createAttemptVocabulary } from './attempt-trace.rules.js';
import { AttemptTraceService } from './attempt-trace.service.js';

/** The trace of an attempt whose every open label is one that nobody foresaw. */
async function strangeTrace() {
  const { ended } = endedRecords({
    attempts: [usageAttempt({ item: 'new/model', provider: 'new' })],
  });
  const asked: unknown[] = [];
  const service = new AttemptTraceService(
    {
      listCalls: (operationId) => {
        asked.push(operationId);
        const inputs = {
          instructions: {},
          model: 'new/model',
          tools: [{ name: 'made_up', digest: '0'.repeat(64) }],
          settings: {
            tool_choice: { type: 'tool' },
            provider: { only: ['new'], data_collection: 'perhaps' },
            reasoning: { effort: 'high' },
          },
        };
        return Promise.resolve([modelCallRow({ stopReason: 'bored', inputs })]);
      },
    },
    {
      listCalls: (turn) => {
        asked.push(turn);
        const code = 'a hidden door';
        return Promise.resolve([toolCallRow({ tool: 'made_up', code })]);
      },
    },
    routes,
  );
  const record = await service.trace(ended, {
    outcome: 'failed',
    reason: 'model_failure',
  });
  return { record, asked };
}

it('SP-481 the calls are read by the operation and the turn of the attempt', async () => {
  const { record, asked } = await strangeTrace();
  assert.deepEqual(asked, [OPERATION, { scopeId: STORY, turnId: ATTEMPT }]);
  assert.equal(record.children?.length, 2);
});

/** What the real tracer complains of in this record; it is asked at once, and nothing is sent. */
function complaintsOf(record: AttemptRecord): string[] {
  const complaints: string[] = [];
  const tracing = startAgentTracing({
    endpoint: 'http://127.0.0.1:9/v1/traces',
    apiKey: 'test-key',
    serviceName: 'story-play',
    projectName: 'story-play-tests',
    vocabulary: createAttemptVocabulary(routes),
    onDiagnostic: (code) => complaints.push(code),
  });
  assert.ok(tracing !== undefined);
  tracing.record(record);
  return complaints;
}

it('SP-485 an attempt full of labels that no list knows is still taken whole by the tracer', async () => {
  const { record } = await strangeTrace();
  assert.deepEqual(complaintsOf(record), []);
  assert.doesNotMatch(
    JSON.stringify(record),
    /bored|new\/model|made_up|hidden door/,
  );
});

it('SP-483 a trace with a word that no list declares is refused by the tracer', async () => {
  const { record } = await strangeTrace();
  const attributes = { ...record.attributes, path: 'world/door.md' };
  assert.deepEqual(complaintsOf({ ...record, attributes }), [
    'agent_tracing_span_rejected',
  ]);
});
