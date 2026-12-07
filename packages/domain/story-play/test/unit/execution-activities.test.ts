import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Db, Tx } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { z } from 'zod';
import {
  generateStep,
  StepUnacknowledged,
  type StepCustody,
} from '../../src/activities/generate-step.js';
import {
  createActivities,
  type StoryPlayActivityDeps,
} from '../../src/activities/index.js';
import { recordNotInvoked } from '../../src/attempts/tools.js';
import {
  installPreviewPublisher,
  type PreviewPublisher,
} from '../../src/progress/preview-publisher.js';

const calls = [{ toolCallId: 'c1', toolName: 'write_file', input: { a: 1 } }];
const native = (cost: object) => ({
  kind: 'ok' as const,
  finishReason: 'tool-calls',
  toolCalls: calls,
  content: [{ type: 'tool-call', toolCallId: 'c1' }],
  responseMessages: [
    {
      role: 'assistant',
      content: [{ type: 'tool-call', ...calls[0] }],
    },
  ],
  quantity: { state: 'known' as const, value: 7 },
  cost,
  cleanup: 'confirmed' as const,
});
const KNOWN = { state: 'known', value: '0.01' };

/** Custody fakes that record their order; the Models lane between them is real. */
async function runStep(
  custody: Partial<Record<keyof StepCustody, unknown>> = {},
  cost: object = KNOWN,
  tokens?: object,
  preview?: PreviewPublisher,
) {
  const sent: unknown[] = [];
  const order: string[] = [];
  const settled: Record<string, unknown>[] = [];
  const committed = (value: unknown) => ({ status: 'committed', value });
  const fakes: Record<string, unknown> = {
    captureBodies: async (_db: unknown, _story: unknown, bodies: unknown[]) =>
      bodies.map((_, i) => ({ digest: `d${i}`, erased: false })),
    prepareStableWire: async (
      _db: unknown,
      _invoker: unknown,
      request: unknown,
    ) => {
      sent.push(request);
      return {
        kind: 'stable',
        wire: { sha256: 'w', size: 1, bytes: new Uint8Array(1) },
      };
    },
    reserveStep: async (_db: unknown, _deps: unknown, input: unknown) => {
      sent.push(input);
      return committed({ kind: 'reserved', binding: {}, usageAttemptId: 'u' });
    },
    authorizeStep: async () => ({ kind: 'authorized', permit: {} }),
    releaseUnsentStep: async () => committed({ kind: 'released' }),
    storeResult: async () => ({ digest: 'r', erased: false }),
    settleStep: async (_db: unknown, input: Record<string, unknown>) => {
      settled.push(input);
      return committed({
        kind: 'settled',
        incident: false,
        status: 'proposals',
        reason: null,
      });
    },
    recordEffectId: async () => committed({}),
    consumePermit: () => ({ status: 'consumed' }),
    ...custody,
  };
  const traced = Object.fromEntries(
    Object.entries(fakes).map(([name, fake]) => [
      name,
      (...args: unknown[]) => {
        order.push(name);
        return (fake as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  ) as unknown as StepCustody;
  const outcome = generateStep(
    {
      db: {} as Db,
      policy: {} as never,
      custody: traced,
      preview,
      invoker: {
        prepareWire: async () => {
          throw new Error('faked by custody');
        },
        invokeNative: async (request, ctx) => {
          sent.push(request);
          order.push('send');
          ctx.preview?.offer('delta', 5);
          assert.equal(ctx.consume(new Uint8Array(1)), true);
          await ctx.onEffectId('gen-1');
          return { ...native(cost), ...(tokens && { tokens }) } as never;
        },
      },
    },
    {
      storyId: 's',
      attemptId: 'a',
      userId: 'u',
      executorRef: 'e',
      run: { namespace: 'n', workflowId: 'w', runId: 'r' },
      operationId: 'op',
      try: 1,
      signal: new AbortController().signal,
      tools: {
        toolsFor: () => ({
          write_file: { inputSchema: z.strictObject({ a: z.number() }) },
        }),
      },
      request: {
        operationRef: 'a:r:a',
        stepId: 'a:s1',
        logicalAttemptId: 'a:s1:a1',
        instructions: 'write',
        messages: [{ role: 'user', content: 'go' }],
        exposure: ['write_file'],
        finalOnly: false,
        terminal: { tool: 'write_file' },
        remaining: {
          deadlineAt: Date.now() + 60_000,
          inputTokens: 10,
          outputTokens: 10,
        },
      },
    },
  );
  return { outcome, order, settled, sent };
}

test('a step captures, reserves, authorizes, sends once and settles in order', async () => {
  const { outcome, order, settled } = await runStep();
  assert.equal((await outcome).kind, 'proposals');
  assert.deepEqual(
    order.filter((name) => name !== 'consumePermit'),
    [
      'captureBodies',
      'prepareStableWire',
      'reserveStep',
      'authorizeStep',
      'send',
      'recordEffectId',
      'storeResult',
      'settleStep',
    ],
  );
  assert.deepEqual(settled[0]!.evidence, {
    providerEffectId: 'gen-1',
    amountLexeme: '0.01',
    measurements: [],
  });
});

test('only a development deployment with a preview transport publishes anything', async () => {
  const published: string[] = [];
  const redis = {
    publish: async (channel: string) => void published.push(channel),
  };
  const db = {} as Db;
  for (const OFFSCREEN_DEPLOYMENT of ['production', 'staging', undefined]) {
    const preview = installPreviewPublisher(
      db,
      { OFFSCREEN_DEPLOYMENT } as never,
      redis,
    );
    assert.equal(preview, undefined);
    await (
      await runStep({}, KNOWN, undefined, preview)
    ).outcome;
  }
  const development = {
    OFFSCREEN_DEPLOYMENT: 'development-poc' as const,
    DEV_INSPECTORS: [],
  };
  assert.equal(installPreviewPublisher(db, development, undefined), undefined);
  // No designated inspector: installed, and still silent.
  await (
    await runStep(
      {},
      KNOWN,
      undefined,
      installPreviewPublisher(db, development, redis),
    )
  ).outcome;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(published, []);
});

test('a step offers its deltas to the installed preview under its own identity', async () => {
  const seen: unknown[] = [];
  const { outcome } = await runStep({}, KNOWN, undefined, {
    forStep: (target) => async (text) => {
      seen.push({ ...target, text });
      return true;
    },
  });
  assert.equal((await outcome).kind, 'proposals');
  assert.deepEqual(seen, [
    { storyId: 's', attemptId: 'a', stepId: 'a:s1', text: 'delta' },
  ]);
});

test('the quoted output cap is on the checked wire and on the send', async () => {
  const { outcome, sent } = await runStep();
  await outcome;
  assert.deepEqual(
    sent.map((s) => (s as { maxOutputTokens: number }).maxOutputTokens),
    [10, 10, 10],
  );
});

test('reported token counts reach settlement; an unreported one stays absent', async () => {
  const measurements = async (tokens: object) => {
    const { outcome, settled } = await runStep({}, KNOWN, tokens);
    await outcome;
    return (settled[0]!.evidence as { measurements: unknown }).measurements;
  };
  const input = { state: 'known', name: 'input_tokens', value: '4' };
  assert.deepEqual(await measurements({ input: 4, output: 0 }), [
    input,
    { state: 'known', name: 'output_tokens', value: '0' },
  ]);
  assert.deepEqual(await measurements({ input: 4 }), [input]);
});

test('an unknown cost is settled as unknown and ends the turn', async () => {
  const { outcome, settled } = await runStep({}, { state: 'absent' });
  assert.equal((await outcome).kind, 'unknown');
  assert.equal(
    (settled[0]!.evidence as { amountLexeme: unknown }).amountLexeme,
    null,
  );
});

test('a lane refusal at T1 sends nothing and keeps the Usage reason', async () => {
  const { outcome, order } = await runStep({
    reserveStep: async () => ({
      status: 'committed',
      value: { kind: 'refused', reason: 'unresolved_effect' },
    }),
  });
  assert.deepEqual(await outcome, {
    kind: 'refused',
    code: 'unresolved_effect',
  });
  assert.ok(!order.includes('send') && !order.includes('authorizeStep'));
});

test('an unacknowledged T2 or settlement is thrown to recovery', async () => {
  const t2 = await runStep({
    authorizeStep: async () => ({ kind: 'commit_unknown' }),
  });
  await assert.rejects(t2.outcome, StepUnacknowledged);
  assert.ok(!t2.order.includes('send'));
  const b = await runStep({
    settleStep: async () => ({ status: 'commitUnknown' }),
  });
  await assert.rejects(b.outcome, StepUnacknowledged);
});

test('an erased result is settled and never returned', async () => {
  const { outcome } = await runStep({
    settleStep: async () => ({
      status: 'committed',
      value: {
        kind: 'settled',
        incident: false,
        status: 'failed',
        reason: 'content-erased',
      },
    }),
  });
  assert.deepEqual(await outcome, { kind: 'failed', code: 'content-erased' });
});

test('not-invoked rows need the same executor on a live attempt', async () => {
  const run = async (status: string, executor: string) => {
    const statements: string[] = [];
    const tx = {
      execute: async (query: SQL) => {
        statements.push(new PgDialect().sqlToQuery(query).sql);
        return { rows: [{ status, executor_ref: 'e' }] };
      },
    } as unknown as Tx;
    const db = {
      transaction: (body: (t: Tx) => Promise<unknown>) => body(tx),
    } as unknown as Db;
    await recordNotInvoked(db, {
      attemptId: 'a',
      executorRef: executor,
      effects: [
        {
          effectKey: 'a:e0',
          toolName: 't',
          toolVersion: '1',
          inputDigest: 'x',
          effectiveInputDigest: 'x',
        },
      ],
    });
    return statements;
  };
  for (const status of ['running', 'sealed'])
    assert.match((await run(status, 'e'))[1]!, /do nothing/);
  await assert.rejects(run('held', 'e'), AuthorityDenied);
  await assert.rejects(run('running', 'other'), AuthorityDenied);
});

test('abandon closes only this Run or an unbound attempt, and failures are sanitized', async () => {
  const closes: string[] = [];
  const abandon = async (bound: string | null) => {
    const activities = createActivities({
      db: {
        execute: async () => ({
          rows: [{ story_id: 's', executor_ref: bound }],
        }),
      },
      runtime: () => ({
        run: { namespace: 'n', workflowId: 'w', runId: 'r' },
        signal: new AbortController().signal,
        heartbeat: () => undefined,
      }),
      operations: {
        closeAttempt: async () => {
          closes.push('bound');
          return { status: 'committed', value: { kind: 'sealed' } };
        },
        closeUnboundAttempt: async () => {
          closes.push('unbound');
          return { status: 'commitUnknown' };
        },
      },
    } as unknown as StoryPlayActivityDeps);
    await activities.abandon({ attemptId: 'a', failureCode: 'x' });
  };
  await abandon('["n","w","r"]');
  await abandon('["n","w","other"]');
  await assert.rejects(abandon(null), { type: 'story_play_activity_failed' });
  assert.deepEqual(closes, ['bound', 'unbound']);
});
