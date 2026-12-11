// OBS-03 T05: Temporal's native OpenTelemetry plugin and the AI SDK's native telemetry give
// one connected trace for a real attempt, with the model call under its generateStep
// Activity. A test only: the application installs neither. Provider-free, spans stay in
// memory. Run only through `pnpm test:traced-tree`, which provides the isolated container.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  createStepInvoker,
  createTransport,
} from '@offscreen/models/execution';
import { OpenTelemetry } from '@ai-sdk/otel';
import { context, propagation } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';
import { Client } from '@temporalio/client';
import { OpenTelemetryPlugin } from '@temporalio/interceptors-opentelemetry-v2';
import { registerTelemetry } from 'ai';
import { createActivities } from '../../../src/activities/index.js';
import { launchStory } from '../../../src/commands/launch.js';
import { quoteLaunch } from '../../../src/commands/quotes.js';
import {
  attemptWorkflowId,
  startAdmitted,
} from '../../../src/execution/start.js';
import {
  createHarness,
  KEYS,
  ROUTE,
  SCRIPTED_DEV_AUTHORITY,
  SCRIPTED_DEV_RUNTIME,
} from '../launch-admission.harness.js';
import {
  createDataConverter,
  KeyRing,
  script,
  requireTemporalCli,
  TASK_QUEUE,
  TestWorkflowEnvironment,
  Worker,
} from './setup.js';

/** Refuses to run where a real service or credential could be reached. */
function requireIsolation(): void {
  const interfaces = readFileSync('/proc/net/dev', 'utf8')
    .trimEnd()
    .split('\n')
    .slice(2)
    .map((line) => line.split(':')[0]?.trim());
  const admitted = [
    'HOME',
    'DB_TEST_ADMIN_URL',
    'TEMPORAL_CLI',
    'NODE_TEST_CONTEXT',
    'NODE_TEST_WORKER_ID',
  ];
  assert.deepEqual(interfaces, ['lo'], 'network is not isolated');
  assert.deepEqual(
    Object.keys(process.env).filter((name) => !admitted.includes(name)),
    [],
    'environment is not clean',
  );
}

async function startTracing() {
  // Published as an ES module only; these tests compile to CommonJS.
  const { enrichSpanWithOpenInference, OpenInferenceSimpleSpanProcessor } =
    await import('@arizeai/openinference-vercel');
  const contexts = new AsyncLocalStorageContextManager().enable();
  context.setGlobalContextManager(contexts);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  const resource = resourceFromAttributes({ 'service.name': 'obs-03-test' });
  const exporter = new InMemorySpanExporter();
  const processor = new OpenInferenceSimpleSpanProcessor({ exporter });
  const provider = new BasicTracerProvider({
    resource,
    spanProcessors: [processor],
  });
  const tracer = provider.getTracer('obs-03-test');
  registerTelemetry(
    new OpenTelemetry({
      tracer,
      enrichSpan: enrichSpanWithOpenInference,
      providerMetadata: false,
    }),
  );
  const plugin = new OpenTelemetryPlugin({
    resource,
    spanProcessor: processor,
    tracer,
  });
  return { exporter, provider, plugin };
}

/** The span and every recorded parent above it, nearest first. */
function lineage(
  span: ReadableSpan,
  byId: ReadonlyMap<string, ReadableSpan>,
): ReadableSpan[] {
  const line = [span];
  for (;;) {
    const current = line.at(-1);
    assert.ok(current, 'lineage is empty');
    const parentId = current.parentSpanContext?.spanId;
    if (parentId === undefined) {
      return line;
    }
    const parent = byId.get(parentId);
    assert.ok(
      parent,
      `${current.name} has a parent that was not recorded`,
    );
    line.push(parent);
  }
}

/** Runs one funded launch to its published opening and returns every recorded span. */
async function runTracedLaunch() {
  const tracing = await startTracing();
  const h = await createHarness();
  let env: TestWorkflowEnvironment | undefined;
  try {
    env = await TestWorkflowEnvironment.createLocal({
      server: {
        executable: {
          type: 'existing-path',
          path: requireTemporalCli(),
        },
        ip: '127.0.0.1',
        ui: false,
      },
    });
    const blobs = new Map<string, Uint8Array>();
    const namespace: string = env.namespace ?? 'default';
    const dataConverter = createDataConverter({
      keyRing: new KeyRing({ current: { id: 'k1', key: randomBytes(32) } }),
      claimCheck: {
        namespace,
        thresholdBytes: 2_048,
        storage: {
          putIfAbsent(key: string, bytes: Uint8Array, _contentType: string) {
            if (blobs.has(key)) {
              return Promise.resolve('already-exists' as const);
            }
            blobs.set(key, bytes.slice());
            return Promise.resolve('written' as const);
          },
          get(key: string) {
            const stored = blobs.get(key);
            assert.ok(stored, `missing claim-check blob ${key}`);
            return Promise.resolve(stored);
          },
        },
      },
    });
    const client = new Client({
      connection: env.connection,
      namespace,
      dataConverter,
      plugins: [tracing.plugin],
    });
    const invoker = createStepInvoker({
      transport: await createTransport({
        kind: 'scripted',
        script,
        baseURL: ROUTE.endpoint,
        endpointPath: '/chat/completions',
        maxRequestBytes: 2 * 1024 * 1024,
        maxResponseBytes: 8 * 1024 * 1024,
        effectIdHeaders: ['x-generation-id'],
      }),
      model: ROUTE.modelId,
      routing: {
        only: [ROUTE.providerId],
        allow_fallbacks: false,
        require_parameters: true,
        data_collection: 'deny',
        zdr: true,
      },
      caps: {
        events: 200_000,
        textUnits: 1024 * 1024,
        metadataBytes: 512 * 1024,
        rawBytes: 8 * 1024 * 1024,
      },
    });
    const deps = {
      db: h.db,
      client,
      taskQueue: TASK_QUEUE,
      log: () => undefined,
      authority: h.deps().authority,
      invokers: { scripted: invoker },
    };
    const worker = await Worker.create({
      connection: env.nativeConnection,
      namespace,
      taskQueue: TASK_QUEUE,
      workflowsPath: require.resolve('@offscreen/story-play/workflows'),
      dataConverter,
      activities: createActivities(deps),
      plugins: [tracing.plugin],
    });

    const player = await h.player();
    const quoted = await quoteLaunch(
      h.db,
      {
        authority: SCRIPTED_DEV_AUTHORITY,
        storyRuntime: SCRIPTED_DEV_RUNTIME,
        keys: KEYS,
        release: h.release,
      },
      player.actor,
      {
        kind: 'custom',
        premise: 'A bell under the tide.',
        profilePin: player.pin,
      },
    );
    assert.ok(quoted.status === 'quoted', JSON.stringify(quoted));
    const launched = await launchStory(h.db, h.deps(), player.actor, {
      launchId: quoted.launchId,
      selection: quoted.effectiveSelection,
      quoteToken: quoted.quoteToken,
    });
    assert.ok(launched.status === 'admitted', JSON.stringify(launched));
    assert.ok(launched.attemptId, 'launch admitted without attempt id');
    const selectedAttemptId = launched.attemptId;
    const attempts = () =>
      h.rows<{ id: string; purpose: string; status: string }>(
        `select a.id, m.purpose, a.status
           from story_play_attempt a join story_play_admission m on m.id = a.admission_id
          where m.story_id = $1 order by m.purpose`,
        [launched.storyId],
      );
    await worker.runUntil(async () => {
      await startAdmitted(launched, deps);
      assert.ok(launched.attemptId);
      const result = (id: string) =>
        client.workflow.getHandle(attemptWorkflowId(id)).result();
      await result(selectedAttemptId);
      for (const attempt of await attempts()) {
        await result(attempt.id);
      }
    });
    const finished = await attempts();

    await env.teardown();
    env = undefined;
    await tracing.provider.forceFlush();
    const spans = tracing.exporter.getFinishedSpans();
    return { finished, spans, selected: selectedAttemptId };
  } finally {
    await env?.teardown();
    await tracing.provider.shutdown();
    await h.close();
  }
}

test('one attempt is one connected trace with its model call under generateStep', async () => {
  requireIsolation();
  const { finished, spans, selected } = await runTracedLaunch();
  assert.deepEqual(
    finished.map((a) => [a.purpose, a.status]),
    [
      ['initialization', 'published'],
      ['opening', 'published'],
    ],
  );

  // The client's start span is the one that exists with or without Worker instrumentation.
  const start = spans.find(
    (span) =>
      span.name.startsWith('StartWorkflow:') &&
      span.attributes.temporalWorkflowId === attemptWorkflowId(selected),
  );
  const names = spans.map((span) => span.name).join('\n');
  assert.ok(start, `no start span for the attempt:\n${names}`);
  const traceId = start.spanContext().traceId;
  const trace = spans.filter((span) => span.spanContext().traceId === traceId);
  const byId = new Map(trace.map((span) => [span.spanContext().spanId, span]));

  const models = trace.filter(
    (span) => span.attributes['openinference.span.kind'] === 'LLM',
  );
  assert.ok(models.length > 0, `no model span in the trace:\n${names}`);
  for (const model of models) {
    assert.ok(
      lineage(model, byId).some(
        (span) => span.name === 'RunActivity:generateStep',
      ),
      `${model.name} is not under the generateStep Activity`,
    );
  }
  assert.ok(
    trace.some((span) => span.name.startsWith('RunWorkflow:')),
    'no workflow span in the trace',
  );
  const roots = new Set(
    trace.map((span) => {
      const root = lineage(span, byId).at(-1);
      assert.ok(root, 'trace span has no root');
      return root;
    }),
  );
  assert.equal(roots.size, 1, 'the trace has more than one root');

  const reasoning = spans.flatMap((span) =>
    Object.entries(span.attributes).filter(
      ([key, value]) =>
        key.includes('reasoning') ||
        String(value).includes('"type":"reasoning"'),
    ),
  );
  assert.deepEqual(reasoning, []);
});
