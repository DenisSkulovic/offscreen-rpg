// Builders shared by the specification tests: a scope with a real advisory lock, a call input and
// observations of the rows the call leaves in Usage.
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { StepInvocationService } from '@offscreen/models/execution';
import type {
  CallScope,
  ModelCallInput,
} from '../../src/record/model-call.types.js';
import type { ModelCallDeps } from './services.js';
import type { Funded } from './funded.js';
import type { TestDatabase } from '@offscreen/db/test-database';
import { rowsOf } from './rows.js';

export type Invoker = Pick<StepInvocationService, 'prepareWire' | 'invoke'>;

/** A scope whose lock is a transaction-level advisory lock on its id. */
export function newScope(): CallScope {
  const id = randomUUID();
  return {
    id,
    lock: async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`,
      );
    },
  };
}

export const deps = (fx: TestDatabase, invoker: Invoker): ModelCallDeps => ({
  db: fx.db,
  invoker,
  clock: () => new Date(),
});

export function callInput(
  f: Funded,
  scope: CallScope,
  over: Partial<ModelCallInput> = {},
): ModelCallInput {
  return {
    operationId: f.operationId,
    execution: f.execution,
    ordinal: 1,
    scope,
    admit: () => Promise.resolve(true),
    route: {
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      host: 'host-a',
    },
    inputText: JSON.stringify({ instructions: 'Be brief', prompt: 'hi' }),
    instructionIds: { fixed: 'fixed-1' },
    deadline: new Date(Date.now() + 60_000),
    request: {
      maxOutputTokens: 100,
      instructions: 'Be brief',
      messages: [{ role: 'user', content: 'hi' }],
      abortSignal: new AbortController().signal,
    },
    quote: () => 1_000n,
    prices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    ...over,
  };
}

/** The invoker with some of its operations replaced. */
export const wrapped = (base: Invoker, patch: Partial<Invoker>): Invoker => ({
  prepareWire: (request) => base.prepareWire(request),
  invoke: (request, ctx) => base.invoke(request, ctx),
  ...patch,
});

export interface UsageView {
  readonly state: string;
  readonly key: string;
  readonly authorized: boolean;
  readonly effectId: string | null;
}

export async function attemptsOf(
  fx: TestDatabase,
  operationId: string,
): Promise<UsageView[]> {
  const rows = await rowsOf(
    fx,
    `select state, attempt_key, authorized_at is not null as authorized, effect_id
       from usage_attempt where operation_id = $1 order by created_at`,
    [operationId],
  );
  return rows.map((row) => ({
    state: String(row.state),
    key: String(row.attempt_key),
    authorized: row.authorized === true,
    effectId: typeof row.effect_id === 'string' ? row.effect_id : null,
  }));
}

/** The basis of each cost in the ledger of the operation's attempts, in order. */
export async function ledgerOf(
  fx: TestDatabase,
  operationId: string,
): Promise<string[]> {
  const rows = await rowsOf(
    fx,
    `select s.basis from usage_settlement s join usage_attempt a on a.id = s.attempt_id
      where a.operation_id = $1 order by s.recorded_at, s.id`,
    [operationId],
  );
  return rows.map((row) => String(row.basis));
}

export async function rowOf(
  fx: TestDatabase,
  operationId: string,
  ordinal = 1,
) {
  const [row] = await rowsOf(
    fx,
    'select *, (extract(epoch from deadline) * 1000)::bigint as deadline_ms from model_call where operation_id = $1 and ordinal = $2',
    [operationId, ordinal],
  );
  return row;
}
