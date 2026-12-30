import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import type { RunningAttempt } from '../../src/story/running-attempt.types.js';
import { REPO_ROOT } from './repo-root.js';

export const exporter = new InMemorySpanExporter();

// One provider for the process of each spec that imports these builders.
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);

export const NOW = '2026-12-22T10:00:00.000Z';
export const STORY = '00000000-0000-4000-8000-000000000003';
export const ATTEMPT = '00000000-0000-4000-8000-00000000000a';
export const OPERATION = '00000000-0000-4000-8000-000000000002';
export const STEP = '00000000-0000-4000-8000-000000000001';

export const runningAttempt: RunningAttempt = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: STEP,
  base: 0,
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: OPERATION,
  executionRef: 'exec',
  startedAt: new Date(NOW),
  capMicrousd: 500,
};

export const DECLARED = new Set(
  /keep_keys\(span\.attributes, \[(.*)\]\).*"offscreen\.story-play"$/mu
    .exec(
      readFileSync(
        join(REPO_ROOT, 'infra/platform/observability/dev/collector.yaml'),
        'utf8',
      ),
    )?.[1]
    ?.match(/[^", ]+/gu),
);

export function onlySpan() {
  const [span, ...rest] = exporter.getFinishedSpans();
  assert.ok(span !== undefined, 'no span');
  assert.equal(rest.length, 0);
  assert.deepEqual(
    Object.keys(span.attributes).filter((key) => !DECLARED.has(key)),
    [],
    'the collector would drop this span',
  );
  return span;
}

export const IDENTITY = {
  'offscreen.story.id': STORY,
  'offscreen.story.attempt.id': ATTEMPT,
};
