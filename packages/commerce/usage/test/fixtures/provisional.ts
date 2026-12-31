// Helpers of the specification tests of the metering statements (USG-D02). Operations are looked up
// by name and called with loosely typed input.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import type { Db } from '@offscreen/db';
import * as administration from './administration.js';
import * as composition from './funded.js';
import * as root from '../../src/public/reads.index.js';
import { authorizeAttempt, bindExecution, settleAttempt } from './funded.js';
import { run, show, tomorrow } from './usage.js';

export interface Result {
  readonly kind: string;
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
export function alloc(route: Route, maxMicrousd: bigint): Allocation {
  return { ...route, maxMicrousd };
}

/** The five scopes of a route, widest first: everything, source, provider, source and provider, item. */
export function scopesOf(route: Route): readonly Partial<Route>[] {
  return [
    {},
    { source: route.source },
    { provider: route.provider },
    { source: route.source, provider: route.provider },
    route,
  ];
}

export function scopeParts(
  scope: Partial<Route> = {},
): Record<keyof Route, string | null> {
  return {
    source: scope.source ?? null,
    provider: scope.provider ?? null,
    item: scope.item ?? null,
  };
}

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

export async function setScoped(owner: Db, spec: LimitSpec): Promise<Result> {
  const setLimit = operation(administration, 'setLimit');
  return await run(owner, (tx, fin) => setLimit(tx, fin, limitInput(spec)));
}

export async function retireScoped(
  owner: Db,
  spec: LimitSpec,
): Promise<Result> {
  const retireLimit = operation(administration, 'retireLimit');
  const { amountMicrousd: _amount, ...named } = limitInput(spec);
  return await run(owner, (tx, fin) => retireLimit(tx, fin, named));
}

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
    subjectId: 'subject-1',
    ...overrides,
  };
}

/**
 * Opening and checking headroom at a chosen time. The service reads its injected clock once after
 * the finance lock is held (USG-63); `openOperationAt` and `checkHeadroomAt` in `funded.ts` give it
 * a clock that reads `at`, for the calendar and elapsed-window tests.
 */
const ADMISSION_MODULE = './funded.js';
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
  return await run(db, (tx, fin) => step(tx, fin, input, at.toISOString()));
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
    (result.kind === 'opened' || result.kind === 'existing') &&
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
  assert.equal(bound.kind, 'bound');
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
  assert.equal(reservation.kind, 'reserved', show(reservation));
  const attemptId = reservation.attemptId;
  assert.ok(typeof attemptId === 'string');
  const authorized = await run(db, (tx, fin) =>
    authorizeAttempt(tx, fin, { attemptId, execution: 'exec-1' }),
  );
  assert.equal(authorized.kind, 'authorized', show(authorized));
  return attemptId;
}

/** Whole micro-USD as the provider's decimal USD (below one dollar). */
export function usd(microusd: bigint): string {
  return `0.${microusd.toString().padStart(6, '0')}`;
}

export function settleCost(
  db: Db,
  attemptId: string,
  costUsd: string,
  effectId: string = randomUUID(),
) {
  return run(db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd, effectId },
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
  assert.equal(settled.kind, 'settled', show(settled));
  return operationId;
}

export async function rows<T extends object>(
  admin: Client,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  return (await admin.query<T>(text, [...params])).rows;
}

/** How many rows the rest of the statement, from its `FROM` on, finds. */
export async function count(
  admin: Client,
  text: string,
  params: readonly unknown[] = [],
): Promise<number> {
  const [found] = await rows<{ n: string }>(
    admin,
    `
      SELECT
        count(*)::text AS n ${text}
    `,
    params,
  );
  return Number(found?.n);
}

/** An instant `minutes` after `base`. */
export function later(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * 60_000);
}
