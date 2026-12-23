// The spans of the package, collected by a real OpenTelemetry SDK provider. Importing this file
// installs the provider for the test file's process.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { REPO_ROOT } from './repo-root.js';

export const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());

/** The attribute keys the development collector declares for the scope; one more drops the span (OBG-4). */
const DECLARED = new Set(
  /keep_keys\(span\.attributes, \[(.*)\]\).*"offscreen\.model-execution"$/mu
    .exec(
      readFileSync(
        join(REPO_ROOT, 'infra/platform/observability/dev/collector.yaml'),
        'utf8',
      ),
    )?.[1]
    ?.match(/[^", ]+/gu),
);

/** The one span written since the last reset, which the collector would keep. */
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
