// Helpers of the specification tests of the metering statements marked `(not built)` (USG-D02).
// Operations are looked up by name and called with loosely typed input, so the tests compile
// before the operations and shapes exist. Every name and shape here that the package does not
// export today is PROVISIONAL; construction adjusts it and keeps the asserted outcomes.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import type { Db } from '@offscreen/db';
import * as administration from '../../src/account-administration.js';
import * as composition from '../../src/composition/index.js';
import * as root from '../../src/index.js';
import {
  authorizeAttempt,
  bindExecution,
  settleAttempt,
} from '../../src/composition/index.js';
import { run, show, tomorrow } from './usage.js';

export interface Result {
  readonly status: string;
  readonly reason?: string;
  readonly version?: number;
  readonly operationId?: string;
  readonly attemptId?: string;
  readonly [key: string]: unknown;
}

/** Looks an operation up by name in an entry's exports, so a file compiles before it exists. */
export function operation(
  entry: object,
  name: string,
): (...args: unknown[]) => Promise<Result> {
  const found: unknown = Reflect.get(entry, name);
  assert.ok(typeof found === 'function', `${name} is not exported yet`);
  return (...args) => Promise.resolve(Reflect.apply(found, undefined, args));
}

export const entries = { administration, composition, root } as const;

export interface Route {
  readonly source: string;
  readonly provider: string;
  readonly item: string;
}
export interface Allocation extends Route {
  readonly maxMicrousd: bigint;
}
export const ROUTE_A: Route = {
  source: 'llm',
  provider: 'openrouter',
  item: 'model-a',
};
export const ROUTE_B: Route = {
  source: 'llm',
  provider: 'openrouter',
  item: 'model-b',
};
export const ROUTE_IMAGE: Route = {
  source: 'image',
  provider: 'openrouter',
  item: 'image-1',
};
export const alloc = (route: Route, maxMicrousd: bigint): Allocation => ({
  ...route,
  maxMicrousd,
});

/** The five scopes of a route, widest first: everything, source, provider, source and provider, item. */
export const scopesOf = (route: Route): readonly Partial<Route>[] => [
  {},
  { source: route.source },
  { provider: route.provider },
  { source: route.source, provider: route.provider },
  route,
];

export const scopeParts = (scope: Partial<Route> = {}) => ({
  source: scope.source ?? null,
  provider: scope.provider ?? null,
  item: scope.item ?? null,
});

export interface LimitSpec {
  readonly accountId: string | null;
  readonly amountMicrousd: bigint;
  readonly window?: string;
  readonly scope?: Partial<Route>;
  readonly durationMinutes?: number | null;
  readonly expectedVersion?: number | null;
  readonly mode?: 'scripted' | 'live';
  readonly changeId?: string;
  readonly operatorId?: string;
  readonly reason?: string;
}

/** PROVISIONAL input of `setLimit` and `retireLimit`: scope, window and duration name the limit. */
export function limitInput(spec: LimitSpec): Record<string, unknown> {
  return {
    changeId: spec.changeId ?? randomUUID(),
    mode: spec.mode ?? 'scripted',
    accountId: spec.accountId,
    scope: scopeParts(spec.scope),
    window: spec.window ?? 'lifetime',
    durationMinutes: spec.durationMinutes ?? null,
    amountMicrousd: spec.amountMicrousd,
    expectedVersion: spec.expectedVersion ?? null,
    operatorId: spec.operatorId ?? 'operator',
    reason: spec.reason ?? 'test',
  };
}

export const setScoped = (owner: Db, spec: LimitSpec): Promise<Result> => {
  const setLimit = operation(administration, 'setLimit');
  return run(owner, (tx, fin) => setLimit(tx, fin, limitInput(spec)));
};

export const retireScoped = (owner: Db, spec: LimitSpec): Promise<Result> => {
  const retireLimit = operation(administration, 'retireLimit');
  const { amountMicrousd: _amount, ...named } = limitInput(spec);
  return run(owner, (tx, fin) => retireLimit(tx, fin, named));
};

/** PROVISIONAL input of `openOperation`: allocations replace the single cap. */
export function opening(
  accountId: string,
  allocations: readonly Allocation[],
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    taskKey: `task/${randomUUID()}`,
    mode: 'scripted',
    accountId,
    allocations,
    maxAttempts: 3,
    deadline: tomorrow(),
    actorId: 'actor',
    purpose: 'opening',
    storyId: 'story-1',
    ...overrides,
  };
}

/**
 * PROVISIONAL admission-time seam (USG-D02-E1 construction decision). Each public admission
 * function reads `clock_timestamp()` once after the finance lock is held and passes it as `at` to
 * an internal step that reads no clock. Calendar and elapsed-window tests call that internal step
 * with a chosen `at`; nothing exported takes a clock. The module and its names
 * (`src/admission.js`, `openOperationAt`, `checkHeadroomAt`) are provisional.
 */
const ADMISSION_MODULE = '../../src/admission.js';
export async function admissionStep(
  name: string,
): Promise<(...args: unknown[]) => Promise<Result>> {
  const found: unknown = await import(ADMISSION_MODULE).catch(() => ({}));
  assert.ok(typeof found === 'object' && found !== null);
  return operation(found, name);
}

/** Runs the internal admission step `name` at the admission time `at`, in its own transaction. */
export async function financeAt(
  db: Db,
  name: string,
  input: Record<string, unknown>,
  at: Date,
): Promise<Result> {
  const step = await admissionStep(name);
  return run(db, (tx, fin) => step(tx, fin, input, at.toISOString()));
}

/** The records of a provisional list result. */
export function records(value: unknown): Record<string, unknown>[] {
  assert.ok(Array.isArray(value), show(value));
  return value.map((item: unknown) => {
    assert.ok(typeof item === 'object' && item !== null, show(item));
    return Object.fromEntries(Object.entries(item));
  });
}

/** Opens one operation, at the admission time `at` when given. */
export function open(
  db: Db,
  input: Record<string, unknown>,
  at?: Date,
): Promise<Result> {
  const openOperation = operation(composition, 'openOperation');
  return at === undefined
    ? run(db, (tx, fin) => openOperation(tx, fin, input))
    : financeAt(db, 'openOperationAt', input, at);
}

export function operationIdOf(result: Result): string {
  assert.ok(
    (result.status === 'opened' || result.status === 'existing') &&
      typeof result.operationId === 'string',
    show(result),
  );
  return result.operationId;
}

/** An opened operation bound to `exec-1`; fails the test for any refusal. */
export async function openBoundTo(
  db: Db,
  accountId: string,
  allocations: readonly Allocation[],
  overrides: Record<string, unknown> = {},
  at?: Date,
): Promise<string> {
  const operationId = operationIdOf(
    await open(db, opening(accountId, allocations, overrides), at),
  );
  const bound = await run(db, (tx, fin) =>
    bindExecution(tx, fin, { operationId, execution: 'exec-1' }),
  );
  assert.equal(bound.status, 'bound');
  return operationId;
}

/** PROVISIONAL: a reservation names its route and may carry the execution host. */
export function reserveRoute(
  db: Db,
  operationId: string,
  route: Route,
  amountMicrousd: bigint,
  extra: Record<string, unknown> = {},
): Promise<Result> {
  const reserveAttempt = operation(composition, 'reserveAttempt');
  return run(db, (tx, fin) =>
    reserveAttempt(tx, fin, {
      operationId,
      execution: 'exec-1',
      attemptKey: `call-${randomUUID()}`,
      ...route,
      amountMicrousd,
      ...extra,
    }),
  );
}

export async function authorizeRoute(
  db: Db,
  operationId: string,
  route: Route,
  amountMicrousd: bigint,
): Promise<string> {
  const reservation = await reserveRoute(
    db,
    operationId,
    route,
    amountMicrousd,
  );
  assert.equal(reservation.status, 'reserved', show(reservation));
  const attemptId = reservation.attemptId;
  assert.ok(typeof attemptId === 'string');
  const authorized = await run(db, (tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
  );
  assert.equal(authorized.status, 'authorized', show(authorized));
  return attemptId;
}

/** Whole micro-USD as the provider's decimal USD (below one dollar). */
export const usd = (microusd: bigint): string =>
  `0.${microusd.toString().padStart(6, '0')}`;

export function settleCost(
  db: Db,
  attemptId: string,
  costUsd: string,
  effectId: string = randomUUID(),
) {
  return run(db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { kind: 'charged', costUsd, effectId },
    }),
  );
}

/** One operation of one allocation, fully settled at `microusd`, admitted at `at`. */
export async function spend(
  db: Db,
  accountId: string,
  route: Route,
  microusd: bigint,
  at?: Date,
): Promise<string> {
  const operationId = await openBoundTo(
    db,
    accountId,
    [alloc(route, microusd)],
    {},
    at,
  );
  const attemptId = await authorizeRoute(db, operationId, route, microusd);
  const settled = await settleCost(db, attemptId, usd(microusd));
  assert.equal(settled.status, 'settled', show(settled));
  return operationId;
}

export async function rows<T extends object>(
  admin: Client,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  return (await admin.query<T>(text, [...params])).rows;
}

export const count = async (
  admin: Client,
  text: string,
  params: readonly unknown[] = [],
): Promise<number> =>
  Number(
    (
      await rows<{ n: string }>(
        admin,
        `select count(*)::text as n ${text}`,
        params,
      )
    )[0]?.n,
  );

/** An instant `minutes` after `base`. */
export const later = (base: Date, minutes: number): Date =>
  new Date(base.getTime() + minutes * 60_000);
