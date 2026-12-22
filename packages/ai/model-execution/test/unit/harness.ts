// Builders shared by the unit specifications: a scripted database under the package's own
// statements, Usage's functions faked at the one place the code calls them, and a scripted invoker.
// Nothing here connects to a database or a provider.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { mock } from 'node:test';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import type {
  PreparedWire,
  StepEvidence,
  StepOutcome,
} from '@offscreen/models/execution';
import { prepareText } from '@offscreen/text-versioning/store';
import type * as composition from '@offscreen/usage/composition';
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

/** The row of a stored call, keys in the table's column order (Drizzle reads by position). */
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
  /** An error answered to the statement whose text includes the key. */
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

/** The server's answer to each statement the package issues, by its text. */
function answerFor(
  world: World,
  events: Events,
  scopeId: string,
  statement: Statement,
  chain: Awaited<ReturnType<typeof chainRow>> | undefined,
) {
  const text = statement.text.trimStart();
  for (const [key, error] of world.failing) {
    if (text.includes(key)) {
      return error;
    }
  }
  if (text.includes('current_setting')) {
    return [{ previous: '0' }];
  }
  if (text.includes('pg_advisory_xact_lock') && text.includes('$1')) {
    if (statement.values[0] === FINANCE_LOCK) {
      if (world.busy > 0) {
        world.busy -= 1;
        return Object.assign(new Error('lock timeout'), {
          code: '55P03',
          severity: 'ERROR',
        });
      }
      events.push('finance-lock');
    }
    return [];
  }
  if (text.startsWith('select erased_at is not null')) {
    return [{ erased: world.erased }];
  }
  if (text.startsWith('with recursive')) {
    return chain === undefined ? [] : [chain];
  }
  if (text.startsWith('select 1 from model_call')) {
    return world.stillDelivered ? [{ '?column?': 1 }] : [];
  }
  if (text.startsWith('insert into "model_call"')) {
    events.push('insert model_call');
    world.row ??= callRow({ scopeId });
    return [];
  }
  if (text.startsWith('update "model_call"')) {
    if (!world.updateMoves) {
      return { rows: [], rowCount: 0 };
    }
    // A full-row `returning` is the reset of a released call to its next key.
    return text.includes('returning "id", "operation_id"')
      ? [
          callRow({
            state: 'recorded',
            reservationKey: String(statement.values[1]),
          }),
        ]
      : { rows: [{ id: CALL_ID }], rowCount: 1 };
  }
  return selectAnswer(world, text);
}

function selectAnswer(world: World, text: string) {
  if (text.startsWith('select "scope_id" from "model_call"')) {
    const bound = world.bound ?? world.row?.scopeId;
    return bound === undefined ? [] : [{ scope_id: bound }];
  }
  if (text.startsWith('select "state" from "model_call"')) {
    return world.calls.map(({ state }) => ({ state }));
  }
  if (text.startsWith('select "id", "operation_id"')) {
    const wanted = text.includes('"ordinal" = $') ? [world.row] : world.calls;
    return wanted.filter((row) => row !== undefined);
  }
  return [];
}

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
  return scriptedDatabase((statement) =>
    answerFor(world, events, SCOPE, statement, chain),
  );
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
  t.after(async () => {
    usage.restore();
    await database.close();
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
