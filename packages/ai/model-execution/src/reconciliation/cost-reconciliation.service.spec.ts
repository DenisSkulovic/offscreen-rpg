// Specification: estimated costs are corrected from the suppliers' records (MEX-55 to MEX-57), over
// Usage's fake and stub suppliers. A real OpenTelemetry SDK provider collects the spans.
import assert from 'node:assert/strict';
import { beforeEach, it, type TestContext } from 'node:test';
import { trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createModelServices } from '@offscreen/models/execution';
import { fakeUsage, type SeededAttempt } from '@offscreen/usage/testing';
import { CostReconciliationService } from './cost-reconciliation.service.js';
import {
  RECONCILIATION_BUDGET_MS,
  type CostSupplier,
} from './reconciliation.types.js';

const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  }),
);
beforeEach(() => {
  exporter.reset();
});

const OPERATION = '00000000-0000-4000-8000-0000000000a1';
const NOW = new Date('2026-06-01T01:00:00.000Z');

/** The nth attempt, an estimate of 0.0002 USD of the 500 reserved; a lower n is due earlier. */
const estimate = (n: number, over: Partial<SeededAttempt> = {}) => ({
  attemptId: `00000000-0000-4000-8000-00000000000${String(n)}`,
  attemptKey: `k${String(n)}`,
  state: 'settled' as const,
  basis: 'estimated' as const,
  provider: 'openrouter',
  item: 'model-a',
  host: 'host-a',
  effectId: `gen-${String(n)}`,
  amountMicrousd: 500n,
  costUsd: '0.0002',
  endedAt: '2026-06-01T00:00:00.000Z',
  reconcileAfter: `2026-06-01T00:0${String(n)}:00.000Z`,
  ...over,
});

/** The supplier's record of a generation, with the cost as written; `over` replaces its fields. */
const record = (id: string, cost: string, over: object = {}) => {
  const fields = { id, model: 'model-a', provider_name: 'host-a' };
  const text = JSON.stringify({ ...fields, is_byok: false, ...over });
  return new Response(`{"data":${text.slice(0, -1)},"total_cost":${cost}}}`);
};

type Answers = Readonly<Record<string, () => Response | Promise<Response>>>;

function setup(attempts: readonly SeededAttempt[], answers: Answers) {
  const events: string[] = [];
  const usage = fakeUsage({
    operations: [{ operationId: OPERATION, attempts }],
    now: () => NOW,
    onCall: (name) => events.push(name),
  });
  const { db } = scriptedDatabase();
  const { charges } = createModelServices({
    transport: {
      kind: 'scripted',
      baseURL: 'https://scripted.invalid/api/v1',
      endpointPath: '/chat/completions',
      maxRequestBytes: 1,
      maxResponseBytes: 1,
      effectIdHeaders: [],
      script: () => new Response('unused', { status: 500 }),
      generation: (id) => {
        events.push(`read ${id}`);
        const answer = answers[id];
        return answer === undefined
          ? Promise.reject(new Error(`no record scripted for ${id}`))
          : answer();
      },
    },
    model: 'model-a',
    routing: {
      only: ['host-a'],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: { events: 1, textUnits: 1, metadataBytes: 1, rawBytes: 1 },
  });
  const supplier: CostSupplier = {
    supplier: 'openrouter',
    readCharge: (call, signal) => charges.readCharge(call, signal),
  };
  const pass = (
    over: {
      suppliers?: readonly CostSupplier[];
      budgetMs?: number;
      rows?: number;
      signal?: AbortSignal;
    } = {},
  ) =>
    new CostReconciliationService(
      db,
      usage.services,
      over.suppliers ?? [supplier],
    ).reconcileCosts(
      {
        rows: over.rows ?? 10,
        budgetMs: over.budgetMs ?? RECONCILIATION_BUDGET_MS,
      },
      over.signal ?? new AbortController().signal,
    );
  const costs = () =>
    usage.operation(OPERATION)?.attempts.map((a) => a.costMicrousd);
  return { usage, events, pass, costs, supplier };
}

function warnings(t: TestContext) {
  const { mock } = t.mock.method(console, 'warn', () => undefined);
  return () => mock.calls.map((call) => call.arguments as unknown[]);
}

/** The counts on the one span of the pass. */
function counted() {
  const spans = exporter.getFinishedSpans();
  assert.equal(spans.length, 1);
  assert.equal(spans[0]?.name, 'reconcile costs');
  return spans[0].attributes;
}
const counts = (over: Record<string, number>) => ({
  'gen_ai.provider.name': 'openrouter',
  ...Object.fromEntries(
    Object.entries({
      ...{ claimed: 0, corrected: 0, unchanged: 0 },
      ...{ postponed: 0, ended: 0, failed: 0 },
      ...over,
    }).map(([name, n]) => [`offscreen.reconciliation.${name}`, n]),
  ),
});

it('MEX-55 MEX-57 a pass commits its claim, reads each due record once, longest due first, and records each answer apart', async (t) => {
  const warned = warnings(t);
  const s = setup([estimate(3), estimate(2), estimate(1)], {
    'gen-1': () => record('gen-1', '0.00035', { cancelled: true }),
    'gen-2': () => new Response('{}', { status: 404 }),
    'gen-3': () => record('gen-3', '0.1', { model: 'model-b' }),
  });
  await s.pass();
  assert.deepEqual(s.events, [
    ...['financeTransaction', 'claimReconciliations'],
    ...['read gen-1', 'financeTransaction', 'correctAttempt'],
    ...['read gen-2', 'financeTransaction', 'postponeReconciliation'],
    ...['read gen-3', 'financeTransaction', 'postponeReconciliation'],
  ]);
  assert.deepEqual(s.costs(), [200n, 200n, 350n]);
  assert.deepEqual(s.usage.inputsOf('postponeReconciliation'), [
    { attemptId: estimate(2).attemptId },
    { attemptId: estimate(3).attemptId, otherIdentity: true },
  ]);
  assert.deepEqual(
    counted(),
    counts({ claimed: 3, corrected: 1, postponed: 1, ended: 1 }),
  );
  assert.deepEqual(warned(), [
    [
      `reconciliation: attempt ${estimate(3).attemptId}: the record is of another model or host`,
    ],
  ]);
});

it('MEX-55 a pass claims only its suppliers’ attempts, at most the row limit, and writes no span when none is due', async () => {
  const s = setup(
    [estimate(1, { provider: 'fal' }), estimate(2), estimate(3)],
    { 'gen-2': () => new Response('{}', { status: 404 }) },
  );
  await s.pass({ rows: 1 });
  assert.deepEqual(s.usage.inputsOf('claimReconciliations'), [
    { provider: 'openrouter', limit: 1, claimSeconds: 60 },
  ]);
  assert.deepEqual(
    s.events.filter((e) => e.startsWith('read')),
    ['read gen-2'],
  );
  exporter.reset();
  await s.pass({ suppliers: [{ ...s.supplier, supplier: 'scripted' }] });
  assert.equal(exporter.getFinishedSpans().length, 0);
});

it('MEX-55 without a supplier a pass does nothing', async () => {
  const s = setup([estimate(1)], {});
  await s.pass({ suppliers: [] });
  assert.deepEqual(s.events, []);
});

it('MEX-55 MEX-57 a row that fails leaves its attempt, logs no error text and does not stop the others', async (t) => {
  const warned = warnings(t);
  const s = setup([estimate(1), estimate(2), estimate(3)], {
    'gen-1': () => record('gen-1', '0.0003'),
    'gen-2': () => record('gen-2', '0.0003'),
    'gen-3': () => record('gen-3', '0.0003'),
  });
  s.usage.answer('correctAttempt', new Error('secret text'), 1);
  s.usage.answer(
    'correctAttempt',
    { status: 'denied', reason: 'attempt_missing' },
    1,
  );
  s.usage.answer(
    'postponeReconciliation',
    { status: 'denied', reason: 'attempt_missing' },
    1,
  );
  await s.pass();
  assert.deepEqual(s.costs(), [200n, 200n, 300n]);
  assert.deepEqual(counted(), counts({ claimed: 3, corrected: 1, failed: 2 }));
  assert.deepEqual(
    warned(),
    [
      [1, 'the answer was not recorded'],
      [2, 'the cost was refused'],
      [2, 'the answer was not recorded'],
    ].map(([n, text]) => [
      `reconciliation: attempt ${estimate(Number(n)).attemptId}: ${String(text)}`,
    ]),
  );
});

it('MEX-55 MEX-57 a cost Usage cannot hold is logged and postpones the reads', async (t) => {
  const warned = warnings(t);
  const s = setup([estimate(1)], {
    'gen-1': () => record('gen-1', '1000000000000000000'),
  });
  await s.pass();
  assert.deepEqual(s.usage.inputsOf('postponeReconciliation'), [
    { attemptId: estimate(1).attemptId },
  ]);
  assert.deepEqual(s.costs(), [200n]);
  assert.deepEqual(counted(), counts({ claimed: 1, postponed: 1 }));
  assert.deepEqual(warned(), [
    [`reconciliation: attempt ${estimate(1).attemptId}: the cost was refused`],
  ]);
});

it('MEX-55 a pass whose claim is refused reads nothing', async () => {
  const s = setup([estimate(1)], {});
  s.usage.answer('financeTransaction', { status: 'denied', reason: 'busy' }, 1);
  await s.pass();
  assert.deepEqual(s.events, ['financeTransaction']);
});

it('MEX-57 a correction above the reservation and a contradicted cost are logged', async (t) => {
  const warned = warnings(t);
  const s = setup([estimate(1), estimate(2), estimate(3)], {
    'gen-1': () => record('gen-1', '0.000501'),
    'gen-2': () => record('gen-2', '0.0005'),
    'gen-3': () => record('gen-3', '0.0005'),
  });
  const second = estimate(2).attemptId;
  s.usage.answer('correctAttempt', (input, proceed) =>
    input.attemptId === second ? { status: 'conflict' } : proceed(),
  );
  await s.pass();
  assert.deepEqual(
    counted(),
    counts({ claimed: 3, corrected: 2, unchanged: 1 }),
  );
  assert.deepEqual(warned(), [
    [
      `reconciliation: attempt ${estimate(1).attemptId}: the cost is above the reservation`,
    ],
    [
      `reconciliation: attempt ${second}: the record contradicts the cost already reported`,
    ],
  ]);
});

it('MEX-55 MEX-56 a pass takes nothing once its time is spent, and a read cut short records nothing', async () => {
  for (const over of [{ budgetMs: 0 }, { signal: AbortSignal.abort() }]) {
    const s = setup([estimate(1)], {});
    await s.pass(over);
    assert.deepEqual(s.events, []);
  }
  const controller = new AbortController();
  const s = setup([estimate(1), estimate(2)], {
    'gen-1': () => {
      controller.abort();
      return Promise.reject(new Error('aborted'));
    },
  });
  await s.pass({ signal: controller.signal });
  assert.deepEqual(s.events, [
    'financeTransaction',
    'claimReconciliations',
    'read gen-1',
  ]);
});

it('MEX-55 MEX-56 the pass is bounded by its budget, and its claim outlasts it by 30 seconds', async (t) => {
  const spent = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => spent.signal);
  const s = setup([estimate(1), estimate(2)], {
    'gen-1': () => {
      spent.abort();
      return record('gen-1', '0.0003');
    },
  });
  await s.pass({ budgetMs: 1_001 });
  // The first deadline asked for is the pass's; each read sets its own after it.
  assert.deepEqual(timeout.mock.calls[0]?.arguments, [1_001]);
  assert.deepEqual(s.usage.inputsOf('claimReconciliations'), [
    { provider: 'openrouter', limit: 10, claimSeconds: 32 },
  ]);
  assert.equal(s.events.filter((event) => event.startsWith('read')).length, 1);
});

it('MEX-57 a cost reported already is counted unchanged', async () => {
  const s = setup([estimate(1)], {
    'gen-1': () => record('gen-1', '0.0003'),
  });
  s.usage.answer('correctAttempt', { status: 'existing' });
  await s.pass();
  assert.deepEqual(counted(), counts({ claimed: 1, unchanged: 1 }));
});
