import { z } from 'zod';
import { CLOSING_OUTCOMES } from '../../db/tables/column.table.js';
import { text } from '../../input/input-value.rules.js';
import { mode, uuid } from '../../input/input-value.schema.js';
import { micro } from '../../money/money.schema.js';
import { routePart } from '../../allowance/meters/scope.schema.js';
import { buildRouteKey } from '../../allowance/meters/meter.rules.js';
import { MAX_BIGINT } from '../../money/money.rules.js';
import { toRouteOrder } from './operation-input.mapper.js';

/** The bound of USG-67: a payer's operation has 1 to 8 allocations. */
const MAX_ALLOCATIONS = 8;

const instant = z.union([z.date(), z.iso.datetime({ offset: true })]);

const allocation = z.strictObject({
  source: routePart,
  provider: routePart,
  item: routePart,
  /** The most this route may hold, settle and reserve together. */
  maxMicrousd: micro.min(1n),
});

/** 1 to 8 distinct routes whose sum is a valid cap. */
const allocations = z
  .array(allocation)
  .min(1)
  .max(MAX_ALLOCATIONS)
  .refine(
    (list) => new Set(list.map(buildRouteKey)).size === list.length,
    'distinct routes',
  )
  .refine(
    (list) => list.reduce((sum, a) => sum + a.maxMicrousd, 0n) <= MAX_BIGINT,
    'a cap within the bigint domain',
  );

export const headroomInput = z
  .strictObject({ accountId: uuid, mode, allocations })
  .transform(toRouteOrder);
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
  .transform(toRouteOrder);
export type OpenInput = z.input<typeof openInput>;

export const bindInput = z.strictObject({
  operationId: uuid,
  execution: text(),
});
export type BindInput = z.input<typeof bindInput>;

export const closeInput = z.strictObject({
  operationId: uuid,
  execution: text().nullable(),
  outcome: z.enum(CLOSING_OUTCOMES),
});
export type CloseInput = z.input<typeof closeInput>;

export const deliverabilityInput = z.strictObject({ operationId: uuid });
export type DeliverabilityInput = z.input<typeof deliverabilityInput>;
