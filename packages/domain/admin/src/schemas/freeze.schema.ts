import { z } from 'zod';
import {
  capSchema,
  instantSchema,
  lowercaseUuidSchema,
  positiveRevisionSchema,
  reasonSchema,
  totalSchema,
  userIdSchema,
} from './values.schema.js';

/* The browser-safe shapes of freezing and of the list of Usage's accounts. */

/* ---------- Freeze ---------- */

export const freezeStateSchema = z.strictObject({
  frozen: z.boolean(),
  version: positiveRevisionSchema,
  operatorId: userIdSchema,
  reason: z.string().max(1024),
  changedAt: instantSchema,
});
export type FreezeState = z.infer<typeof freezeStateSchema>;

/* ---------- Freeze commands and reads ---------- */

/** Freezes or unfreezes the platform's spending. */
export const setPlatformFreezeSchema = z.strictObject({
  frozen: z.boolean(),
  /* The freeze version the operator read; null when nothing was recorded. */
  expectedVersion: positiveRevisionSchema.nullable(),
  reason: reasonSchema,
});
export type SetPlatformFreeze = z.infer<typeof setPlatformFreezeSchema>;

/** Freezes or unfreezes one account's spending. */
export const setFreezeSchema = setPlatformFreezeSchema.extend({
  accountId: lowercaseUuidSchema,
});
export type SetFreeze = z.infer<typeof setFreezeSchema>;

export const freezeReceiptSchema = z.strictObject({
  status: z.enum(['applied', 'sameCommand']),
  version: positiveRevisionSchema,
});
export type FreezeReceipt = z.infer<typeof freezeReceiptSchema>;

export const platformFreezeSchema = z.strictObject({
  freeze: freezeStateSchema.nullable(),
  observedAt: instantSchema,
});
export type PlatformFreeze = z.infer<typeof platformFreezeSchema>;

const accountFreezeShape = {
  platformFreeze: freezeStateSchema.nullable(),
  observedAt: instantSchema,
};

/** One account's freeze and the platform's, with no figure. */
export const accountFreezeSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('missingAccount'),
    ...accountFreezeShape,
  }),
  z.strictObject({
    status: z.literal('account'),
    accountId: lowercaseUuidSchema,
    accountFreeze: freezeStateSchema.nullable(),
    ...accountFreezeShape,
  }),
]);
export type AccountFreeze = z.infer<typeof accountFreezeSchema>;

/* ---------- GET /api/admin/usage-accounts ---------- */

const modeTotalsSchema = z.strictObject({
  allowanceMicrousd: capSchema.nullable(),
  spentMicrousd: totalSchema,
  /** What of it is an estimate that may still change. */
  provisionalMicrousd: totalSchema,
});

export const usageAccountsQuerySchema = z.strictObject({
  cursor: userIdSchema.optional(),
});
export type UsageAccountsQuery = z.infer<typeof usageAccountsQuerySchema>;

export const usageAccountsSchema = z.strictObject({
  accounts: z
    .array(
      z.strictObject({
        userId: userIdSchema,
        createdAt: instantSchema,
        frozen: z.boolean(),
        modes: z.strictObject({
          scripted: modeTotalsSchema,
          live: modeTotalsSchema,
        }),
      }),
    )
    .max(50),
  /** The user to resume after; null on the last page. */
  next: userIdSchema.nullable(),
  observedAt: instantSchema,
});
export type UsageAccounts = z.infer<typeof usageAccountsSchema>;
