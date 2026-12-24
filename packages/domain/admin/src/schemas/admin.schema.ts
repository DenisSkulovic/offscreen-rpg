import { z } from 'zod';
import { freezeStateSchema } from './freeze.schema.js';
import { boundedText, utf8Length } from './values.rules.js';
import {
  userIdSchema,
  lowercaseUuidSchema,
  environmentSchema,
  instantSchema,
  capSchema,
  positiveRevisionSchema,
  totalSchema,
  signedTotalSchema,
  reasonSchema,
} from './values.schema.js';

/*
 * Shapes shared by the Control web screens, the API and the server code. This file
 * runs in the browser, so it imports Zod only. Money and revisions are decimal
 * strings, never Number. Unknown fields are rejected.
 */

const MAX_GRANTS = 200;
/* AuthN does not limit names. This is far above any real one; a longer name is
 * refused rather than cut. */
const MAX_NAME_BYTES = 4096;

/* ---------- Actions and grants ---------- */

export const adminActionSchema = z.enum([
  'control.enter',
  'account.summary.read',
  'account.usage.read',
  'account.allowance.set',
  'platform.freeze.set',
]);
export type AdminAction = z.infer<typeof adminActionSchema>;

export const adminGrantSchema = z
  .strictObject({
    designationId: lowercaseUuidSchema,
    actorUserId: userIdSchema,
    action: adminActionSchema,
    resourceUserId: userIdSchema.nullable(),
    environment: environmentSchema,
    purpose: z.literal('local-development-administration'),
    expiresAt: instantSchema,
  })
  .refine((grant) => {
    const targetless = ['control.enter', 'platform.freeze.set'];
    if (targetless.includes(grant.action)) {
      return grant.resourceUserId === null;
    }
    return (
      grant.action !== 'account.summary.read' || grant.resourceUserId !== null
    );
  }, 'only an exact user may be read or a target left out');
export type AdminGrant = z.infer<typeof adminGrantSchema>;

export const adminGrantsSchema = z
  .array(adminGrantSchema)
  .max(MAX_GRANTS)
  .superRefine((grants, context) => {
    const designated = new Set<string>();
    const allowed = new Set<string>();
    for (const grant of grants) {
      const designation = JSON.stringify([
        grant.designationId,
        grant.action,
        grant.resourceUserId,
      ]);
      const permission = JSON.stringify([
        grant.actorUserId,
        grant.action,
        grant.resourceUserId,
        grant.environment,
      ]);
      if (designated.has(designation) || allowed.has(permission)) {
        context.addIssue({ code: 'custom', message: 'duplicate grant' });
        return;
      }
      designated.add(designation);
      allowed.add(permission);
    }
  });

/* ---------- GET /api/admin/me ---------- */

export const adminMeSchema = z.strictObject({
  environment: environmentSchema,
  actions: z
    .array(adminActionSchema)
    .max(adminActionSchema.options.length)
    .refine(
      (actions) => new Set(actions).size === actions.length,
      'duplicate action',
    ),
});
export type AdminMe = z.infer<typeof adminMeSchema>;

/* ---------- GET /api/admin/accounts and /accounts/:userId ---------- */

const accountSummaryShape = {
  userId: userIdSchema,
  name: z
    .string()
    .refine((value) => utf8Length(value) <= MAX_NAME_BYTES, 'name too long'),
  createdAt: instantSchema,
};

export const adminAccountSchema = z.strictObject({
  ...accountSummaryShape,
  observedAt: instantSchema,
});
export type AdminAccount = z.infer<typeof adminAccountSchema>;

export const adminAccountsSchema = z.strictObject({
  accounts: z.array(z.strictObject(accountSummaryShape)).max(MAX_GRANTS),
  observedAt: instantSchema,
});
export type AdminAccounts = z.infer<typeof adminAccountsSchema>;

/* ---------- GET /api/admin/accounts/:userId/usage ---------- */

export const modeSchema = z.enum(['scripted', 'live']);
export type Mode = z.infer<typeof modeSchema>;

/* A part of a Usage scope: a source, a supplier or a model name; an absent part covers all. */
const scopePartSchema = boundedText(256).refine(
  (value) => !value.includes('\u001f'),
  'unit separator is not allowed',
);

/** What a limit or a spending row covers: source, then provider, then item. */
const usageScopeSchema = z
  .strictObject({
    source: scopePartSchema.nullable(),
    provider: scopePartSchema.nullable(),
    item: scopePartSchema.nullable(),
  })
  .refine(
    (scope) =>
      scope.item === null || (scope.source !== null && scope.provider !== null),
    'a model is named with its source and supplier',
  );
export type UsageScope = z.infer<typeof usageScopeSchema>;

/** One Usage limit and what it counts, held by the account or by the platform. */
const limitUsageSchema = z.strictObject({
  payer: z.enum(['account', 'platform']),
  scope: usageScopeSchema,
  window: z.enum(['lifetime', 'day', 'week', 'month', 'elapsed']),
  /** Whole minutes of an `elapsed` window; null for every other window. */
  durationMinutes: z.number().int().positive().nullable(),
  limitMicrousd: capSchema,
  version: positiveRevisionSchema,
  /** The current period; null for `lifetime` and for an elapsed limit with no current window. */
  periodStart: instantSchema.nullable(),
  periodEnd: instantSchema.nullable(),
  countedMicrousd: totalSchema,
  settledMicrousd: totalSchema,
  heldMicrousd: totalSchema,
  remainingMicrousd: signedTotalSchema,
});
export type LimitUsage = z.infer<typeof limitUsageSchema>;

/* Usage allows 32 active limits per mode for the platform and 32 for each account. */
const MAX_LIMITS = 64;
const MAX_SPENDING_PAGE = 100; /* Usage's own page bound */

const spendingScopeSchema = z.strictObject({
  scope: usageScopeSchema,
  settledMicrousd: totalSchema,
  heldMicrousd: totalSchema,
});

/** One page of the account's spending by scope; `next` is the scope to resume after, null on the last page. */
const spendingPageShape = {
  scopes: z.array(spendingScopeSchema).max(MAX_SPENDING_PAGE),
  next: usageScopeSchema.nullable(),
};

const modeUsageSchema = z.strictObject({
  limits: z.array(limitUsageSchema).max(MAX_LIMITS),
  /** What of the account's settled money is an estimate that may still change. */
  provisionalMicrousd: totalSchema,
  /** The first page of the account's settled and held spending by scope. */
  spending: z.strictObject(spendingPageShape),
});
export type ModeUsage = z.infer<typeof modeUsageSchema>;

export const accountUsageSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('missingAccount'),
    platformFreeze: freezeStateSchema.nullable(),
    observedAt: instantSchema,
  }),
  z.strictObject({
    status: z.literal('account'),
    accountId: lowercaseUuidSchema,
    accountFreeze: freezeStateSchema.nullable(),
    platformFreeze: freezeStateSchema.nullable(),
    observedAt: instantSchema,
    modes: z.strictObject({ scripted: modeUsageSchema, live: modeUsageSchema }),
  }),
]);
export type AccountUsage = z.infer<typeof accountUsageSchema>;

/* ---------- GET .../usage/spending?mode=&cursor= ---------- */

/** A later page of one mode's spending; `cursor` is the previous page's `next`, as JSON text. */
export const spendingQuerySchema = z.strictObject({
  mode: modeSchema,
  cursor: z
    .string()
    .max(2048)
    .transform((text, context) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        context.addIssue({ code: 'custom', message: 'not JSON' });
        return z.NEVER;
      }
    })
    .pipe(usageScopeSchema),
});
export type SpendingQuery = z.infer<typeof spendingQuerySchema>;

export const spendingPageSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('missingAccount'),
    observedAt: instantSchema,
  }),
  z.strictObject({
    status: z.literal('page'),
    observedAt: instantSchema,
    ...spendingPageShape,
  }),
]);
export type SpendingPage = z.infer<typeof spendingPageSchema>;

/* ---------- PUT .../usage/allowance/:commandId ---------- */

/** Sets the account's lifetime limit in one mode. */
export const setAllowanceSchema = z
  .strictObject({
    mode: modeSchema,
    /* None for a user with no Usage account: it is created with this first limit. */
    accountId: lowercaseUuidSchema.nullable(),
    /* The limit's version the operator read; null when the account has none yet. */
    expectedVersion: positiveRevisionSchema.nullable(),
    limitMicrousd: capSchema,
    reason: reasonSchema,
  })
  .refine(
    (change) => change.accountId !== null || change.expectedVersion === null,
    'a user without an account has no limit version',
  );
export type SetAllowance = z.infer<typeof setAllowanceSchema>;

export const allowanceReceiptSchema = z.strictObject({
  status: z.enum(['applied', 'sameCommand']),
  version: positiveRevisionSchema,
});
export type AllowanceReceipt = z.infer<typeof allowanceReceiptSchema>;

/* ---------- Refusals ---------- */

/** The API's problem-details body (API-41, API-42): its only other field is the request id. */
export const adminProblemSchema = z.strictObject({
  type: z.string().max(256),
  title: z.string().max(256),
  status: z.number().int().min(400).max(599),
  code: z.string().max(128),
  requestId: z.uuid().optional(),
});
export type AdminProblem = z.infer<typeof adminProblemSchema>;

/** The API's refusal codes, so the host only has to pick the HTTP status. */
export type AdminRefusalCode =
  | 'invalid_request'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_available'
  | 'web_owner_changed'
  | 'unavailable'
  /** A change may or may not have been saved. */
  | 'outcome_unknown'
  | 'allowance_revision_mismatch'
  | 'allowance_command_conflict'
  | 'allowance_unavailable'
  | 'freeze_revision_mismatch'
  | 'freeze_command_conflict';
