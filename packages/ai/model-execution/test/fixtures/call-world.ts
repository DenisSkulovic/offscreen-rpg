// Builders shared by the unit specifications of calls: a scripted database under the package's own
// statements, Usage's fake holding what the calls reserved, and a scripted invoker.
// Nothing here connects to a database or a provider.
import { createHash, randomUUID } from 'node:crypto';
import { vi } from 'vitest';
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
  InvokeContext,
} from '@offscreen/models/execution';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { RefusalCode } from '@offscreen/usage/composition';
import {
  fakeUsage,
  type FakeUsage,
  type SeededAttempt,
} from '@offscreen/usage/testing';
import { modelCall } from '../../src/db/tables/index.js';
import type {
  CallScope,
  ModelCallInput,
  Row,
} from '../../src/record/model-call.types.js';
import type { ModelCallDeps } from './services.js';

const textStore = createTextStore();

export const OPERATION = '00000000-0000-4000-8000-0000000000a1';
const EXECUTION = 'execution-1';
export const SCOPE = '00000000-0000-4000-8000-0000000000b1';
export const CALL_ID = '00000000-0000-4000-8000-0000000000c1';
export const ATTEMPT = '00000000-0000-4000-8000-0000000000d1';
export const RESULT_TEXT = '00000000-0000-4000-8000-0000000000e1';
export const INPUT_TEXT_ID = '00000000-0000-4000-8000-0000000000f1';
export const NOW = new Date('2026-12-20T10:00:00.000Z');
export const LATER = new Date(NOW.getTime() + 60_000);

/** What a call of these fixtures was sent with, as its row holds it. */
export const RECORDED_INPUTS = {
  instructions: { fixed: 'fixed-1' },
  model: 'scripted',
  tools: [{ name: 'look', digest: 'look-1' }],
  settings: { max_tokens: 100 },
};

/** The row of a stored call. */
export function callRow(over: Partial<Row> = {}): Row {
  return {
    id: CALL_ID,
    operationId: OPERATION,
    ordinal: 1,
    scopeId: SCOPE,
    deadline: LATER.toISOString(),
    inputTextId: INPUT_TEXT_ID,
    reservationKey: `model-call/${CALL_ID}/1`,
    usageAttemptId: null,
    state: 'recorded',
    resultTextId: null,
    evidence: null,
    inputs: RECORDED_INPUTS,
    createdAt: NOW.toISOString(),
    ...over,
  };
}

/** What the scripted database and Usage hold for one test. */
export interface World {
  /** The call's row; absent until the call is recorded. */
  row: Row | undefined;
  /** Rows of the operation's calls for the recovery read. */
  calls: Row[];
  erased: boolean;
  /** The stored input text of the call, as `resultText`; a scenario records its input's by default. */
  inputText: { text: string; erased?: boolean } | undefined;
  /** The stored result text, as a chain row of the scope; absent means missing. */
  resultText: { text: string; erased?: boolean } | undefined;
  /** The attempts Usage holds; without it, what each call's own state says of its attempt. */
  attempts?: readonly SeededAttempt[];
  /** What the server answers to the next move of a row, once. */
  moveError?: Error;
  /** Whether `update model_call` moved a row. */
  updateMoves: boolean;
  /** The row that another run records first, when this one inserts its own. */
  raced?: Row;
  /** Whether the row is erased before it can be read back after the insert. */
  lostAfterInsert?: boolean;
  /** The scope the first check finds bound to the operation; the row's own when absent. */
  bound?: string;
  /** An error answered to the statement whose text includes the key; it must be asked. */
  failing: Map<string, Error>;
}

export const newWorld = (over: Partial<World> = {}): World => ({
  row: undefined,
  calls: [],
  erased: false,
  inputText: undefined,
  resultText: undefined,
  updateMoves: true,
  failing: new Map(),
  ...over,
});

async function chainRow(id: string, text: string, erased = false) {
  const prepared = await textStore.prepareText(text);
  const frame = prepared.full;
  return {
    target: id,
    id,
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

/** The scope the texts live in, and the stored input and result texts when the test holds them. */
function scopeTexts(
  world: World,
  chains: readonly Awaited<ReturnType<typeof chainRow>>[],
): ExpectedStatement[] {
  return [
    { statement: 'INSERT INTO text_scope', values: [SCOPE], optional: true },
    {
      statement: 'FROM text_scope WHERE id = $1',
      values: [SCOPE],
      answer: () => [{ erased: world.erased }],
      optional: !world.erased,
    },
    ...[INPUT_TEXT_ID, RESULT_TEXT].map((id) => ({
      statement: 'WITH RECURSIVE chain AS (',
      values: [SCOPE, [id]],
      answer: chains.filter((chain) => chain.id === id),
      optional: true,
    })),
    { statement: 'insert into "stored_text"', values: [SCOPE], optional: true },
  ];
}

/** The calls of the operation, read by operation and ordinal, and moved by id and state. */
function storedCalls(world: World, events: Events): ExpectedStatement[] {
  const one =
    'where ("model_call"."operation_id" = $1 and "model_call"."ordinal" = $2)';
  const all =
    /from "model_call" where "model_call"."operation_id" = \$1 order by "model_call"."ordinal"$/;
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
      answer: (statement) => {
        events.push('insert model_call');
        if (!world.lostAfterInsert) {
          world.row ??= world.raced ?? callRow(insertedInputs(statement));
        }
        return [];
      },
    },
    movedCall(world),
  ];
}

/** What the insert of a call says it is sent with. */
function insertedInputs({ values }: Statement): Partial<Row> {
  const text = values.find(
    (value) => typeof value === 'string' && value.startsWith('{"'),
  );
  return { inputs: JSON.parse(String(text)) };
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
    const { moveError } = world;
    if (moveError !== undefined) {
      delete world.moveError;
      return moveError;
    }
    if (!world.updateMoves) {
      return [];
    }
    if (world.row && statement.values.includes(world.row.id)) {
      world.row = { ...world.row, ...changeOf(statement) };
      return storedRows([stored(world.row)])(statement);
    }
    return storedRows([stored(callRow())])(statement);
  },
});

/** What an update of a call sets, by field. */
const changeOf = (statement: Statement): Partial<Row> => {
  const set = setOf(statement);
  return Object.fromEntries(
    Object.entries(getTableColumns(modelCall)).flatMap(([key, { name }]) =>
      name in set ? [[key, set[name]]] : [],
    ),
  );
};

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
  const texts = [
    [INPUT_TEXT_ID, world.inputText],
    [RESULT_TEXT, world.resultText],
  ] as const;
  const chains = await Promise.all(
    texts.flatMap(([id, held]) =>
      held === undefined ? [] : [chainRow(id, held.text, held.erased)],
    ),
  );
  return scriptedDatabase([
    ...[...world.failing].map(([statement, answer]) => ({ statement, answer })),
    {
      statement: 'pg_advisory_xact_lock(hashtextextended($1, 1))',
      values: [OPERATION],
      optional: true,
    },
    ...scopeTexts(world, chains),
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
    inputs: {
      model: 'scripted',
      tools: [{ name: 'look', digest: 'look-1' }],
      settings: { max_tokens: 100 },
    },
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
  result: { kind: 'cancelled', code: 'caller_abort' },
  possiblySent: false,
  cleanup: 'confirmed',
});

/** What the invoker saw: each send's permit answers, and its early effect ids. */
export interface InvokerScript {
  outcome: StepOutcome;
  /** Effect ids the stream reports before it ends. */
  effectIds?: readonly string[];
  /** The request serializes differently after the first time: the send carries other bytes. */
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
    preview: undefined as InvokeContext['preview'],
  };
  const invoker: ModelCallDeps['invoker'] = {
    prepareWire: () => {
      seen.prepared += 1;
      return Promise.resolve(
        script.unstable === true && seen.prepared > 1
          ? { ...WIRE, sha256: 'f'.repeat(64) }
          : WIRE,
      );
    },
    invoke: (_request, ctx) => {
      seen.invoked += 1;
      seen.deadlineAt = ctx.deadlineAt;
      seen.preview = ctx.preview;
      if (script.unstable === true) {
        const permit = ctx.consume(new Uint8Array([4, 5, 6]));
        seen.permits.push(permit);
        return Promise.resolve(permit ? script.outcome : unsentOutcome());
      }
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

/** What Usage holds for a call whose row is in this state, or nothing before it is reserved. */
const ATTEMPT_STATE: Partial<Record<string, SeededAttempt['state']>> = {
  reserved: 'reserved',
  authorized: 'authorized',
  released: 'released',
  settled: 'settled',
  accepted: 'settled',
};

function attemptsOf(world: World): SeededAttempt[] {
  const rows = [
    ...(world.row === undefined ? [] : [world.row]),
    ...world.calls,
  ];
  return rows.flatMap((row) => {
    const state = ATTEMPT_STATE[row.state];
    return state === undefined
      ? []
      : [seededAttempt({ attemptKey: row.reservationKey, state })];
  });
}

/** An attempt on `route` with 1,000 micro-USD reserved; a settled one cost what `reported` states. */
export const seededAttempt = (
  over: Partial<SeededAttempt> = {},
): SeededAttempt => ({
  ...route,
  attemptId: ATTEMPT,
  attemptKey: `model-call/${CALL_ID}/1`,
  amountMicrousd: 1_000n,
  ...(over.state === 'settled' && { costUsd: '0.000123', effectId: 'gen-1' }),
  ...over,
});

/** Usage holding the operation of the world's calls; the first attempt it reserves is `ATTEMPT`. */
function usageOfWorld(world: World, events: Events): FakeUsage {
  const attempts = world.attempts ?? attemptsOf(world);
  const ids = attempts.length === 0 ? [ATTEMPT] : [];
  return fakeUsage({
    operations: [
      {
        operationId: OPERATION,
        execution: EXECUTION,
        allocations: [{ ...route, capMicrousd: 100_000n }],
        attempts,
      },
    ],
    newId: () => ids.shift() ?? randomUUID(),
    onCall: (name) => {
      events.push(`usage:${name}`);
    },
  });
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
    execution: EXECUTION,
    ordinal: 1,
    scope: scopeOf(events),
    admit: () => {
      events.push('admit');
      return Promise.resolve(true);
    },
    route,
    inputText: JSON.stringify({ instructions: 'Be brief', prompt: 'hi' }),
    instructionIds: { fixed: 'fixed-1' },
    deadline: LATER,
    request: {
      maxOutputTokens: 100,
      instructions: 'Be brief',
      messages: [{ role: 'user', content: 'hi' }],
      abortSignal: new AbortController().signal,
    },
    quote: () => 1_000n,
    prices: PRICES,
    ...over,
  };
}

/** The application's logger, keeping what is written to it. */
export const recordingLogger = () => ({ warn: vi.fn(), error: vi.fn() });

/** A logger whose every line fails. */
export function throwingLogger() {
  const fail = () => {
    throw new Error('the line was not written');
  };
  return { warn: vi.fn(fail), error: vi.fn(fail) };
}

export interface Options {
  world?: Partial<World>;
  /** Tells Usage what to answer in place of what it holds. */
  tell?: (usage: FakeUsage) => void;
  script?: InvokerScript;
  input?: Partial<ModelCallInput>;
  clock?: () => Date;
  logger?: ReturnType<typeof recordingLogger>;
}

/** One test's database, Usage, invoker and input. */
export async function scenario(options: Options = {}) {
  const events: string[] = [];
  const input = inputOf(events, options.input);
  const world = newWorld({
    inputText: { text: input.inputText },
    ...options.world,
  });
  const database = await scriptedWorld(world, events);
  const usage = usageOfWorld(world, events);
  options.tell?.(usage);
  const { invoker, seen } = scriptedInvoker(
    options.script ?? { outcome: sentOutcome() },
  );
  const log = options.logger ?? recordingLogger();
  return {
    events,
    world,
    statements: database.statements,
    usage,
    seen,
    input,
    log,
    deps: {
      db: database.db,
      usage: usage.services,
      invoker,
      clock: options.clock ?? (() => NOW),
      logger: log,
    },
  };
}

/** The columns an update statement sets, by name. */
export function setOf(
  statement: Statement | undefined,
): Record<string, unknown> {
  const set = /^update "[a-z_]+" set (.*?)(?: where | returning |$)/su.exec(
    statement?.text ?? '',
  )?.[1];
  return Object.fromEntries(
    [...(set ?? '').matchAll(/"([a-z_]+)" = \$(\d+)/gu)].map(
      ([, name, n]): [string, unknown] => {
        const value: unknown = statement?.values[Number(n) - 1];
        return [name ?? '', value];
      },
    ),
  );
}

/** The statements whose text starts with `prefix`. */
export const issued = (statements: readonly Statement[], prefix: string) =>
  statements.filter(({ text }) => text.startsWith(prefix));

/** A named field of a value of unknown shape, or undefined. */
export const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null
    ? Reflect.get(value, key)
    : undefined;

/** A refusal by Usage. */
export const refusal = (code: RefusalCode) =>
  ({ kind: 'refused', code }) as const;
