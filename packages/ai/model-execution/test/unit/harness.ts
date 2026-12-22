// Builders shared by the unit specifications: a scripted database under the package's own
// statements, Usage's functions faked at the one place the code calls them, and a scripted invoker.
// Nothing here connects to a database or a provider.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { mock } from 'node:test';
import { getTableColumns } from 'drizzle-orm';
import {
  scriptedDatabase,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import type {
  PreparedWire,
  StepEvidence,
  StepOutcome,
} from '@offscreen/models/execution';
import { prepareText } from '@offscreen/text-versioning/store';
import type * as composition from '@offscreen/usage/composition';
import { modelCall } from '../../src/db/tables.js';
import type {
  CallScope,
  ModelCallDeps,
  ModelCallInput,
  Row,
} from '../../src/types.js';

export const OPERATION = '00000000-0000-4000-8000-0000000000a1';
export const SCOPE = '00000000-0000-4000-8000-0000000000b1';
export const CALL_ID = '00000000-0000-4000-8000-0000000000c1';
export const ATTEMPT = '00000000-0000-4000-8000-0000000000d1';
export const RESULT_TEXT = '00000000-0000-4000-8000-0000000000e1';
export const NOW = new Date('2026-12-20T10:00:00.000Z');
export const LATER = new Date(NOW.getTime() + 60_000);

/** The row of a stored call. */
export function callRow(over: Partial<Row> = {}): Row {
  return {
    id: CALL_ID,
    operationId: OPERATION,
    ordinal: 1,
    scopeId: SCOPE,
    deadline: LATER.toISOString(),
    inputTextId: '00000000-0000-4000-8000-0000000000f1',
    reservationKey: `model-call/${CALL_ID}/1`,
    usageAttemptId: null,
    state: 'recorded',
    resultTextId: null,
    resultDigest: null,
    evidence: null,
    createdAt: NOW.toISOString(),
    ...over,
  };
}

/** What the scripted database holds for one test. */
export interface World {
  /** The call's row; absent until the call is recorded. */
  row: Row | undefined;
  /** Rows of the operation's calls for the recovery read. */
  calls: Row[];
  erased: boolean;
  /** The stored result text, as a chain row of the scope; absent means missing. */
  resultText: { text: string; erased?: boolean } | undefined;
  /** Whether the accepted row is still delivered (its result text not erased). */
  stillDelivered: boolean;
  /** Whether `update model_call` moved a row. */
  updateMoves: boolean;
  /** The scope the first check finds bound to the operation; the row's own when absent. */
  bound?: string;
  /** How many further requests for Usage's lock time out. */
  busy: number;
  /** An error answered to the statement whose text includes the key; it must be asked. */
  failing: Map<string, Error>;
}

export const newWorld = (over: Partial<World> = {}): World => ({
  row: undefined,
  calls: [],
  erased: false,
  resultText: undefined,
  stillDelivered: true,
  updateMoves: true,
  busy: 0,
  failing: new Map(),
  ...over,
});

const FINANCE_LOCK = 714092631;

async function chainRow(text: string, erased: boolean) {
  const prepared = await prepareText(text);
  const frame = prepared.full;
  return {
    target: RESULT_TEXT,
    id: RESULT_TEXT,
    digest: prepared.digest,
    base_id: null,
    encoding: frame?.encoding ?? 'raw',
    payload: erased ? null : (frame?.payload ?? null),
    erased_at: erased ? NOW.toISOString() : null,
  };
}

type Events = string[];

/** The row as the database holds it, by column name. */
const stored = (row: Row): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(getTableColumns(modelCall)).map(([key, column]) => [
      column.name,
      field(row, key),
    ]),
  );

/** The operation's lock and Usage's own: each busy request times out, then the lock is taken. */
const financeLock = (world: World, events: Events): ExpectedStatement[] => [
  {
    statement: 'lock_timeout',
    answer: [{ previous: '0' }],
    optional: true,
  },
  {
    statement: 'pg_advisory_xact_lock(hashtextextended($1, 1))',
    values: [OPERATION],
    optional: true,
  },
  {
    statement: 'pg_advisory_xact_lock($1)',
    values: [FINANCE_LOCK],
    optional: true,
    answer: () => {
      if (world.busy > 0) {
        world.busy -= 1;
        return Object.assign(new Error('lock timeout'), {
          code: '55P03',
          severity: 'ERROR',
        });
      }
      events.push('finance-lock');
      return [];
    },
  },
];

/** The scope the texts live in, and the stored result text when the test holds one. */
function scopeTexts(
  world: World,
  chain: Awaited<ReturnType<typeof chainRow>> | undefined,
): ExpectedStatement[] {
  return [
    { statement: 'insert into text_scope', values: [SCOPE], optional: true },
    {
      statement: 'from text_scope where id = $1',
      values: [SCOPE],
      answer: [{ erased: world.erased }],
      optional: !world.erased,
    },
    {
      statement: 'with recursive c(',
      values: [SCOPE, [RESULT_TEXT]],
      answer: chain === undefined ? [] : [chain],
      optional: true,
    },
    { statement: 'insert into "stored_text"', values: [SCOPE], optional: true },
    {
      statement: 'select 1 from model_call c join stored_text',
      values: [CALL_ID, RESULT_TEXT],
      answer: world.stillDelivered ? [{ '?column?': 1 }] : [],
      optional: world.stillDelivered,
    },
  ];
}

/** The calls of the operation, read by operation and ordinal, and moved by id and state. */
function storedCalls(world: World, events: Events): ExpectedStatement[] {
  const one =
    'where ("model_call"."operation_id" = $1 and "model_call"."ordinal" = $2)';
  const all = /from "model_call" where "model_call"."operation_id" = \$1$/;
  return [
    {
      statement: 'select "scope_id" from "model_call"',
      values: [OPERATION],
      optional: true,
      answer: () => {
        const bound = world.bound ?? world.row?.scopeId;
        return bound === undefined ? [] : [{ scope_id: bound }];
      },
    },
    {
      statement: one,
      values: [OPERATION],
      optional: true,
      answer: (statement) =>
        storedRows(world.row === undefined ? [] : [stored(world.row)])(
          statement,
        ),
    },
    {
      statement: all,
      values: [OPERATION],
      optional: world.calls.length === 0,
      answer: (statement) => storedRows(world.calls.map(stored))(statement),
    },
    {
      statement: 'insert into "model_call"',
      values: [OPERATION, SCOPE],
      optional: true,
      answer: () => {
        events.push('insert model_call');
        world.row ??= callRow();
        return [];
      },
    },
    movedCall(world),
  ];
}

/** A guarded move names a call and the state it leaves; it moves a row or finds none. */
const movedCall = (world: World): ExpectedStatement => ({
  statement: 'update "model_call" set',
  optional: true,
  answer: (statement) => {
    const ids = [CALL_ID, ...world.calls.map(({ id }) => id)];
    if (!ids.some((id) => statement.values.includes(id))) {
      throw new Error('a call was moved without naming it');
    }
    if (!world.updateMoves) {
      return [];
    }
    // A full-row `returning` is the reset of a released call to its next key.
    const row = callRow({
      state: 'recorded',
      reservationKey: String(statement.values[0]),
    });
    return statement.text.includes(' returning ')
      ? storedRows([stored(row)])(statement)
      : { rows: [], rowCount: 1 };
  },
});

/** The scope of a consumer: its lock only records that it was taken. */
export function scopeOf(events: Events, id = SCOPE): CallScope {
  return {
    id,
    lock: () => {
      events.push('scope-lock');
      return Promise.resolve();
    },
  };
}

export async function scriptedWorld(world: World, events: Events = []) {
  const chain =
    world.resultText === undefined
      ? undefined
      : await chainRow(world.resultText.text, world.resultText.erased ?? false);
  return scriptedDatabase([
    ...[...world.failing].map(([statement, answer]) => ({ statement, answer })),
    ...financeLock(world, events),
    ...scopeTexts(world, chain),
    ...storedCalls(world, events),
  ]);
}

/** A wire whose digest the permit must match. */
export const WIRE: PreparedWire = (() => {
  const bytes = new TextEncoder().encode('{"model":"scripted"}');
  return {
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    size: bytes.length,
  };
})();

export const ANSWER_RESULT = {
  kind: 'answer' as const,
  text: 'Done.',
  responseMessages: [],
};

export const reported = (
  effectIds: readonly string[] = ['gen-1'],
): StepEvidence => ({
  cost: '0.000123',
  effectIds,
  usage: { input: 4, output: 3 },
});

/** A reply that stated neither a cost nor token counts. */
export const unstated = (effectIds: readonly string[] = []): StepEvidence => ({
  effectIds,
  usage: {},
});

export const PRICES = {
  inputMicrousdPerMillionTokens: '150000',
  cachedInputMicrousdPerMillionTokens: '75000',
  outputMicrousdPerMillionTokens: '600000',
};

export function sentOutcome(over: Partial<StepOutcome> = {}): StepOutcome {
  return {
    result: ANSWER_RESULT,
    possiblySent: true,
    evidence: reported(),
    cleanup: 'confirmed',
    ...over,
  };
}

export const unsentOutcome = (): StepOutcome => ({
  result: { kind: 'cancelled', code: 'unsent' },
  possiblySent: false,
  cleanup: 'confirmed',
});

/** What the invoker saw: each send's permit answers, and its early effect ids. */
export interface InvokerScript {
  outcome: StepOutcome;
  /** Effect ids the stream reports before it ends. */
  effectIds?: readonly string[];
  /** The second serialization differs from the first. */
  unstable?: boolean;
  /** Ask the permit with other bytes first. */
  wrongBytesFirst?: boolean;
  /** Never ask the permit (the step was proven unsent before the wire). */
  skipPermit?: boolean;
  /** Runs while the stream is open. */
  during?: () => void;
}

export function scriptedInvoker(script: InvokerScript) {
  const seen = {
    prepared: 0,
    invoked: 0,
    permits: [] as boolean[],
    deadlineAt: undefined as number | undefined,
  };
  const invoker: ModelCallDeps['invoker'] = {
    prepareWire: () => {
      seen.prepared += 1;
      return Promise.resolve(
        script.unstable === true && seen.prepared === 2
          ? { ...WIRE, sha256: 'f'.repeat(64) }
          : WIRE,
      );
    },
    invoke: (_request, ctx) => {
      seen.invoked += 1;
      seen.deadlineAt = ctx.deadlineAt;
      if (script.skipPermit !== true) {
        if (script.wrongBytesFirst === true) {
          seen.permits.push(ctx.consume(new Uint8Array([1, 2, 3])));
        }
        seen.permits.push(ctx.consume(WIRE.bytes));
        seen.permits.push(ctx.consume(WIRE.bytes));
      }
      for (const id of script.effectIds ?? []) {
        Promise.resolve(ctx.onEffectId?.(id)).catch(() => undefined);
      }
      script.during?.();
      return Promise.resolve(script.outcome);
    },
  };
  return { invoker, seen };
}

type Fakes = {
  [
    K in
      | 'reserveAttempt'
      | 'authorizeAttempt'
      | 'releaseAttempt'
      | 'settleAttempt'
      | 'attemptClearance'
  ]: (typeof composition)[K];
};

/** One call Usage received, in order, with the input the package gave it. */
export interface UsageCall {
  readonly name: keyof Fakes;
  readonly input: unknown;
}

const REFUSE = 'a Usage function was called that this test did not expect';

/**
 * Replaces Usage's attempt functions where the package reaches them (the module that owns
 * them), so each test states what Usage answers. `financeTransaction` stays real over the
 * scripted database. Returns what Usage was asked, and restores the real functions.
 */
export function fakeUsage(events: Events, fakes: Partial<Fakes>) {
  const calls: UsageCall[] = [];
  const require = createRequire(__filename);
  const root = path.dirname(
    path.dirname(require.resolve('@offscreen/usage/composition')),
  );
  const owners = [
    ['reserveAttempt', 'attempts.js'],
    ['authorizeAttempt', 'attempts.js'],
    ['releaseAttempt', 'attempts.js'],
    ['settleAttempt', 'settlement.js'],
    ['attemptClearance', 'clearance.js'],
  ] as const;
  const restore: (() => void)[] = [];
  for (const [name, file] of owners) {
    const owner: unknown = require(path.join(root, file));
    if (typeof owner !== 'object' || owner === null) {
      throw new Error('a Usage module did not load');
    }
    const original: unknown = Reflect.get(owner, name);
    const fake = fakes[name];
    const replacement = (
      tx: unknown,
      fin: unknown,
      input: unknown,
    ): unknown => {
      calls.push({ name, input });
      events.push(`usage:${name}`);
      if (fake === undefined) {
        throw new Error(`${REFUSE}: ${name}`);
      }
      const answer: unknown = Reflect.apply(fake, undefined, [tx, fin, input]);
      return answer;
    };
    Reflect.set(owner, name, replacement);
    restore.push(() => Reflect.set(owner, name, original));
  }
  return {
    calls,
    inputsOf: (name: keyof Fakes) =>
      calls.filter((call) => call.name === name).map(({ input }) => input),
    restore: () => {
      for (const undo of restore) {
        undo();
      }
    },
  };
}

export const route = {
  source: 'llm',
  provider: 'openrouter',
  item: 'model-a',
  host: 'host-a',
};

export function inputOf(
  events: Events,
  over: Partial<ModelCallInput> = {},
): ModelCallInput {
  return {
    operationId: OPERATION,
    execution: 'execution-1',
    ordinal: 1,
    scope: scopeOf(events),
    admit: () => {
      events.push('admit');
      return Promise.resolve(true);
    },
    route,
    inputText: JSON.stringify({ instructions: 'Be brief', prompt: 'hi' }),
    deadline: LATER,
    request: {
      maxOutputTokens: 100,
      instructions: 'Be brief',
      messages: [{ role: 'user', content: 'hi' }],
      toolChoice: 'none',
      abortSignal: new AbortController().signal,
    },
    quote: () => 1_000n,
    prices: PRICES,
    ...over,
  };
}

/** Silences and records the package's error logs. */
export function captureErrors() {
  const log = mock.method(console, 'error', () => undefined);
  return {
    lines: () => log.mock.calls.map((call) => String(call.arguments[0])),
    restore: () => {
      log.mock.restore();
    },
  };
}

export const clear: composition.AttemptClearance = {
  status: 'clear',
  attemptId: ATTEMPT,
  state: 'settled',
  amountMicrousd: 1_000n,
  settlement: { costMicrousd: 123n, effectId: 'gen-1' },
};

/** Usage as it answers an ordinary call. */
export const happy: Fakes = {
  reserveAttempt: () =>
    Promise.resolve({ status: 'reserved', attemptId: ATTEMPT }),
  authorizeAttempt: () => Promise.resolve({ status: 'authorized' }),
  releaseAttempt: () => Promise.resolve({ status: 'released' }),
  settleAttempt: () => Promise.resolve({ status: 'settled', flags: [] }),
  attemptClearance: () => Promise.resolve(clear),
};

export const clearanceOf = (
  status: 'pending' | 'flagged',
): composition.AttemptClearance => ({
  status,
  attemptId: ATTEMPT,
  state: 'authorized',
  amountMicrousd: 1_000n,
  settlement: null,
});

export interface Options {
  world?: Partial<World>;
  usage?: Partial<Fakes>;
  script?: InvokerScript;
  input?: Partial<ModelCallInput>;
  clock?: () => Date;
}

/** One test's database, Usage, invoker and input; everything is released when the test ends. */
export async function scenario(
  t: { after: (done: () => void | Promise<void>) => void },
  options: Options = {},
) {
  const events: string[] = [];
  const world = newWorld(options.world);
  const database = await scriptedWorld(world, events);
  const usage = fakeUsage(events, { ...happy, ...options.usage });
  const { invoker, seen } = scriptedInvoker(
    options.script ?? { outcome: sentOutcome() },
  );
  t.after(() => {
    usage.restore();
  });
  return {
    events,
    world,
    statements: database.statements,
    usage,
    seen,
    input: inputOf(events, options.input),
    deps: { db: database.db, invoker, clock: options.clock ?? (() => NOW) },
  };
}

/** The statements whose text starts with `prefix`. */
export const issued = (statements: readonly Statement[], prefix: string) =>
  statements.filter(({ text }) => text.startsWith(prefix));

/** A named field of a value of unknown shape, or undefined. */
export const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null
    ? Reflect.get(value, key)
    : undefined;
