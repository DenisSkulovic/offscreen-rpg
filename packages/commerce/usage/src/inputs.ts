import { z } from 'zod';
import { COST_BASES } from './db/tables/columns.js';
import { MODES, WINDOWS } from './db/tables/index.js';
import { MAX_BIGINT, MoneyFormatError, parseDecimal } from './money.js';

/*
 * The bounds of every input (USG-46, USG-47). A call whose input does not parse refuses
 * with `invalid_input` and writes nothing.
 */

// Policy of USG-47 (REQUIREMENTS.md). Export it if a producer must check the same limit before sending.
const MAX_MEASUREMENTS = 20;
/** The longest page of accounts, scopes or due reads (USG-65, USG-71, USG-73). */
const MAX_PAGE = 100;
/** Policy of USG-73 (REQUIREMENTS.md). */
const MAX_CLAIM_SECONDS = 3_600;

const text = (maxBytes = 256) =>
  z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        !value.includes('\0') &&
        Buffer.byteLength(value, 'utf8') <= maxBytes,
      `1 to ${String(maxBytes)} UTF-8 bytes without NUL`,
    );
/** A scope part or route part: the scope key's separator U+001F never appears in one. */
const routePart = text().refine(
  (value) => !value.includes('\u001f'),
  'no separator character',
);
const micro = z.bigint().min(0n).max(MAX_BIGINT);
const instant = z.union([z.date(), z.iso.datetime({ offset: true })]);
export const uuid = z.uuid();

const cost = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      parseDecimal(value);
      return true;
    } catch (error) {
      if (error instanceof MoneyFormatError) {
        return false;
      }
      throw error;
    }
  }, 'exact decimal USD');

const measurements = z
  .record(text(), z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER))
  .refine(
    (value) => Object.keys(value).length <= MAX_MEASUREMENTS,
    `at most ${String(MAX_MEASUREMENTS)} measurements`,
  );

export const mode = z.enum(MODES);
export type Mode = z.infer<typeof mode>;

/** The bounds of USG-67: an elapsed window lasts 60 to 527,040 whole minutes. */
const MIN_ELAPSED_MINUTES = 60;
const MAX_ELAPSED_MINUTES = 527_040;
/** The bound of USG-67: a payer's operation has 1 to 8 allocations. */
const MAX_ALLOCATIONS = 8;

/** One to three parts of a route; an item names its source and provider (USG-62). */
export const scopeInput = z
  .strictObject({
    source: routePart.nullable(),
    provider: routePart.nullable(),
    item: routePart.nullable(),
  })
  .refine(
    (scope) =>
      scope.item === null || (scope.source !== null && scope.provider !== null),
    'an item names its source and provider',
  );

/** What names a limit and records its change: the same for setting and retiring. */
const limitName = {
  /** The caller's idempotency key. */
  changeId: uuid,
  mode,
  accountId: uuid.nullable(),
  /** What the limit counts; everything when absent. */
  scope: scopeInput.default({ source: null, provider: null, item: null }),
  window: z.enum(WINDOWS),
  /** Whole minutes of an `elapsed` window; none for every other window. */
  durationMinutes: z.number().int().nullable().default(null),
};
export const limitRecord = { operatorId: text(), reason: text(1024) };

const hasValidDuration = (limit: {
  window: string;
  accountId: string | null;
  durationMinutes: number | null;
}): boolean =>
  limit.window === 'elapsed'
    ? limit.accountId !== null &&
      limit.durationMinutes !== null &&
      limit.durationMinutes >= MIN_ELAPSED_MINUTES &&
      limit.durationMinutes <= MAX_ELAPSED_MINUTES
    : limit.durationMinutes === null;
const DURATION_RULE =
  'an elapsed window of an account lasts 60 to 527,040 minutes; no other window has a duration';

export const setLimitInput = z
  .strictObject({
    ...limitName,
    amountMicrousd: micro,
    expectedVersion: z.number().int().positive().nullable(),
    ...limitRecord,
  })
  .refine(hasValidDuration, DURATION_RULE);
export type SetLimitInput = z.input<typeof setLimitInput>;

export const retireLimitInput = z
  .strictObject({
    ...limitName,
    expectedVersion: z.number().int().positive(),
    ...limitRecord,
  })
  .refine(hasValidDuration, DURATION_RULE);
export type RetireLimitInput = z.input<typeof retireLimitInput>;

const allocation = z.strictObject({
  source: routePart,
  provider: routePart,
  item: routePart,
  /** The most this route may hold, settle and reserve together. */
  maxMicrousd: micro.min(1n),
});

const routeKey = (a: { source: string; provider: string; item: string }) =>
  JSON.stringify([a.source, a.provider, a.item]);

/** 1 to 8 distinct routes whose sum is a valid cap. */
const allocations = z
  .array(allocation)
  .min(1)
  .max(MAX_ALLOCATIONS)
  .refine(
    (list) => new Set(list.map(routeKey)).size === list.length,
    'distinct routes',
  )
  .refine(
    (list) => list.reduce((sum, a) => sum + a.maxMicrousd, 0n) <= MAX_BIGINT,
    'a cap within the bigint domain',
  );

/** The allocations in route order, so two spellings of one set compare equal, and the cap they sum to. */
const normalized = <T extends { allocations: z.output<typeof allocations> }>(
  input: T,
) => ({
  ...input,
  allocations: [...input.allocations].sort(
    (a, b) =>
      Number(routeKey(a) > routeKey(b)) - Number(routeKey(a) < routeKey(b)),
  ),
  capMicrousd: input.allocations.reduce((sum, a) => sum + a.maxMicrousd, 0n),
});

export const headroomInput = z
  .strictObject({ accountId: uuid, mode, allocations })
  .transform(normalized);
export type HeadroomInput = z.input<typeof headroomInput>;

export const openInput = z
  .strictObject({
    taskKey: text(),
    mode,
    accountId: uuid,
    allocations,
    maxAttempts: z.number().int().min(1).max(1000),
    deadline: instant,
    actorId: text(),
    purpose: text(),
    storyId: text().nullable(),
  })
  .transform(normalized);
export type OpenInput = z.input<typeof openInput>;

export const bindInput = z.strictObject({
  operationId: uuid,
  execution: text(),
});
export type BindInput = z.input<typeof bindInput>;

export const reserveInput = z.strictObject({
  operationId: uuid,
  execution: text(),
  attemptKey: text(),
  source: text(),
  provider: text(),
  item: text(),
  /** The upstream execution host, when known before dispatch: evidence only. */
  host: text().optional(),
  amountMicrousd: micro,
  /** Only verify the stored attempt of this key; never allocate (USG-57). */
  expect: z.literal('existing').optional(),
});
export type ReserveInput = z.input<typeof reserveInput>;

export const attemptClearanceInput = z.strictObject({
  operationId: uuid,
  attemptKey: text(),
  /** The execution the operation is bound to. */
  binding: text(),
});
export type AttemptClearanceInput = z.input<typeof attemptClearanceInput>;

export const deliverabilityInput = z.strictObject({ operationId: uuid });
export type DeliverabilityInput = z.input<typeof deliverabilityInput>;

export const attemptInput = z.strictObject({
  attemptId: uuid,
  execution: text(),
});
export type AttemptInput = z.input<typeof attemptInput>;

/** `notSent` is Models' proof that the request was never sent (USG-21). */
export const releaseInput = attemptInput.extend({
  notSent: z.literal(true).optional(),
});
export type ReleaseInput = z.input<typeof releaseInput>;

/** Whether the provider stated the cost or the caller worked it out (USG-68). */
const costBasis = z.enum(COST_BASES);

export const outcome = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('charged'),
    costUsd: cost,
    /** Null when the provider gave the call no identity. */
    effectId: text().nullable(),
    basis: costBasis.optional(),
    measurements: measurements.optional(),
    /** The prices the caller used to rate the cost. */
    priceList: measurements.optional(),
    /** The provider named identities that contradict each other: the attempt keeps none. */
    contradictoryEffect: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal('not_charged'),
    effectId: text().nullable(),
    basis: costBasis.optional(),
    measurements: measurements.optional(),
  }),
  z.strictObject({
    kind: z.literal('unknown'),
    /** The provider's identity for the effect, when it is known before the cost. */
    effectId: text().nullable().optional(),
  }),
]);
export type Outcome = z.input<typeof outcome>;

export const settleInput = z.strictObject({
  attemptId: uuid,
  outcome,
});
export type SettleInput = z.input<typeof settleInput>;

/** USG-73: how many due reads one claim takes, and how long it keeps them from another. */
export const claimInput = z.strictObject({
  provider: text(),
  limit: z.number().int().min(1).max(MAX_PAGE),
  claimSeconds: z.number().int().min(1).max(MAX_CLAIM_SECONDS),
});
export type ClaimInput = z.input<typeof claimInput>;

export const correctInput = z.strictObject({
  attemptId: uuid,
  costUsd: cost,
  measurements: measurements.optional(),
});
export type CorrectInput = z.input<typeof correctInput>;

export const postponeInput = z.strictObject({
  attemptId: uuid,
  /** The record found under the attempt's effect identity belongs to another model or host. */
  otherIdentity: z.literal(true).optional(),
});
export type PostponeInput = z.input<typeof postponeInput>;

export const resolveInput = z.strictObject({
  attemptId: uuid,
  outcome: outcome.refine(
    (value) => value.kind !== 'unknown',
    'a known outcome',
  ),
  operatorId: text(),
  reason: text(1024),
});
export type ResolveInput = z.input<typeof resolveInput>;

export const acknowledgeInput = z.strictObject({
  attemptId: uuid,
  flag: z.enum(['overrun', 'effect_conflict', 'amount_conflict']),
  operatorId: text(),
  reason: text(1024),
});
export type AcknowledgeInput = z.input<typeof acknowledgeInput>;

export const closeInput = z.strictObject({
  operationId: uuid,
  execution: text().nullable(),
  outcome: z.enum(['delivered', 'failed']),
});
export type CloseInput = z.input<typeof closeInput>;

export const userInput = text();
export const accountIdInput = uuid;

/** USG-65: one page of an account's scopes, after the scope the last page ended with (none: the first page). */
export const spendingInput = z.strictObject({
  userId: userInput,
  mode,
  after: scopeInput.nullable(),
  limit: z.number().int().min(1).max(MAX_PAGE),
});
export type SpendingInput = z.input<typeof spendingInput>;
