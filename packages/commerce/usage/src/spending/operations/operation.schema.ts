import { z } from 'zod';
import { buildRouteKey } from '../../allowance/meters/meter.rules.js';
import { routePart } from '../../allowance/meters/scope.schema.js';
import { CLOSING_OUTCOMES } from '../../db/tables/column.table.js';
import { text } from '../../input/input-value.rules.js';
import { mode, uuid } from '../../input/input-value.schema.js';
import { MAX_BIGINT } from '../../money/money.rules.js';
import { micro } from '../../money/money.schema.js';
import { userInput } from '../../allowance/accounts/account.schema.js';
import { toRouteOrder } from './operation-input.mapper.js';

export type CheckOpeningInput = z.input<typeof checkOpeningInput>;
export type OpenInput = z.input<typeof openInput>;
export type BindInput = z.input<typeof bindInput>;
export type CloseInput = z.input<typeof closeInput>;
export type DeliverabilityInput = z.input<typeof deliverabilityInput>;

/** The most allocations of one operation (USG-267). */
const MAX_ALLOCATIONS = 8;
/** The most provider calls one operation may allow (USG-264). */
export const MAX_ATTEMPTS = 1000;

const instant = z.union([z.date(), z.iso.datetime({ offset: true })]);

const allocation = z.strictObject({
  source: routePart,
  provider: routePart,
  item: routePart,
  /** The most this route may hold, settle and reserve together (USG-115). */
  maxMicrousd: micro.min(1n),
});

/** Distinct routes whose sum is a valid cap (USG-115, USG-265). */
const allocations = z
  .array(allocation)
  .min(1)
  .max(MAX_ALLOCATIONS)
  .refine(
    (list) => new Set(list.map(buildRouteKey)).size === list.length,
    'distinct routes',
  )
  .refine(
    (list) =>
      list.reduce((sum, { maxMicrousd }) => sum + maxMicrousd, 0n) <=
      MAX_BIGINT,
    'a cap within the bigint domain',
  );

/** Distinct routes, without amounts: an opening compares none (USG-291). */
const routes = z
  .array(
    z.strictObject({
      source: routePart,
      provider: routePart,
      item: routePart,
    }),
  )
  .min(1)
  .max(MAX_ALLOCATIONS)
  .refine(
    (list) => new Set(list.map(buildRouteKey)).size === list.length,
    'distinct routes',
  );

/** Asked of a user, so that a reader need not find the paying account first (USG-294). */
export const checkOpeningInput = z.strictObject({
  userId: userInput,
  mode,
  routes,
  purpose: text(),
});

export const openInput = z
  .strictObject({
    taskKey: text(),
    mode,
    accountId: uuid,
    allocations,
    maxAttempts: z.number().int().min(1).max(MAX_ATTEMPTS),
    deadline: instant,
    actorId: text(),
    purpose: text(),
    subjectId: text().nullable(),
  })
  .transform(toRouteOrder);

export const bindInput = z.strictObject({
  operationId: uuid,
  execution: text(),
});

export const closeInput = z.strictObject({
  operationId: uuid,
  execution: text().nullable(),
  outcome: z.enum(CLOSING_OUTCOMES),
});

export const deliverabilityInput = z.strictObject({ operationId: uuid });
