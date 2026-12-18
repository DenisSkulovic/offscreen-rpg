import { z } from 'zod';

/*
 * Shapes shared by the Control web screens, the API and the server code. This file
 * runs in the browser, so it imports Zod only. Money and revisions are decimal
 * strings, never Number. Unknown fields are rejected.
 */

const MAX_BIGINT = 9223372036854775807n;
const MAX_GRANTS = 200;
/* AuthN does not limit names. This is far above any real one; a longer name is
 * refused rather than cut. */
const MAX_NAME_BYTES = 4096;

const utf8Length = (value: string) => new TextEncoder().encode(value).length;
const hasControlCharacter = (value: string) => /\p{Cc}/u.test(value);

const boundedText = (maxBytes: number) =>
  z.string().refine(
    (value) => {
      const length = utf8Length(value);
      return length >= 1 && length <= maxBytes;
    },
    `1..${String(maxBytes)} UTF-8 bytes`,
  );

/* ---------- Identifiers ---------- */

/** AuthN's opaque user ID. */
export const userIdSchema = boundedText(256).refine(
  (value) => !hasControlCharacter(value),
  'control characters are not allowed',
);
export const lowercaseUuidSchema = z.uuid().lowercase();
/** The checkout's local project name. */
export const environmentSchema = z.string().regex(/^offscreen-[0-9a-f]{16}$/);
const instantSchema = z.iso.datetime();

/* ---------- Money and revisions ---------- */

/* `abort` stops BigInt() from ever seeing text that is not a whole number. */
const bigintText = (min: bigint) =>
  z
    .string()
    .regex(/^(0|[1-9][0-9]{0,18})$/, { abort: true })
    .refine((value) => {
      const parsed = BigInt(value);
      return parsed >= min && parsed <= MAX_BIGINT;
    }, 'out of bigint range');
const capSchema = bigintText(0n);
const positiveRevisionSchema = bigintText(1n);

/* Sums of many rows can exceed a bigint, so only the text length is bounded. */
const totalSchema = z
  .string()
  .max(100)
  .regex(/^(0|[1-9][0-9]*)$/);
const signedTotalSchema = z
  .string()
  .max(100)
  .regex(/^(0|-?[1-9][0-9]*)$/);

/* ---------- Actions and grants ---------- */

export const adminActionSchema = z.enum([
  'control.enter',
  'account.summary.read',
  'account.usage.read',
  'account.allowance.set',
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
  .refine(
    (grant) =>
      (grant.action === 'control.enter') === (grant.resourceUserId === null),
    'only control.enter has no resource user',
  );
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

const MODES = ['scripted', 'live'] as const;
export const modeSchema = z.enum(MODES);
export type Mode = z.infer<typeof modeSchema>;

/** One Usage limit and what it counts, in its account's or the platform's scope. */
const limitUsageSchema = z.strictObject({
  scope: z.enum(['account', 'platform']),
  window: z.enum(['lifetime', 'day']),
  limitMicrousd: capSchema,
  version: positiveRevisionSchema,
  countedMicrousd: totalSchema,
  settledMicrousd: totalSchema,
  heldMicrousd: totalSchema,
  remainingMicrousd: signedTotalSchema,
});
export type LimitUsage = z.infer<typeof limitUsageSchema>;

/* Usage keeps one account and one platform limit per mode, scope and window. */
const MAX_LIMITS = 4;
/* Sources are Usage's own short names; a handful exist. */
const MAX_SOURCES = 20;

const modeUsageSchema = z.strictObject({
  limits: z.array(limitUsageSchema).max(MAX_LIMITS),
  /** The account's settled cost by source, failed operations excluded. */
  settledBySource: z
    .record(boundedText(256), totalSchema)
    .refine(
      (value) => Object.keys(value).length <= MAX_SOURCES,
      'too many sources',
    ),
});
export type ModeUsage = z.infer<typeof modeUsageSchema>;

export const accountUsageSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('missingAccount'),
    observedAt: instantSchema,
  }),
  z.strictObject({
    status: z.literal('account'),
    accountId: lowercaseUuidSchema,
    enabled: z.boolean(),
    observedAt: instantSchema,
    modes: z.strictObject({ scripted: modeUsageSchema, live: modeUsageSchema }),
  }),
]);
export type AccountUsage = z.infer<typeof accountUsageSchema>;

/* ---------- PUT .../usage/allowance/:commandId ---------- */

/** Sets the account's lifetime limit in one mode. */
export const setAllowanceSchema = z.strictObject({
  mode: modeSchema,
  accountId: lowercaseUuidSchema,
  /* The limit's version the operator read; null when the account has none yet. */
  expectedVersion: positiveRevisionSchema.nullable(),
  limitMicrousd: capSchema,
  reason: boundedText(1024).refine(
    (value) => value.trim() !== '' && !hasControlCharacter(value),
    'reason must not be blank or contain control characters',
  ),
});
export type SetAllowance = z.infer<typeof setAllowanceSchema>;

export const allowanceReceiptSchema = z.strictObject({
  status: z.enum(['applied', 'sameCommand']),
  version: positiveRevisionSchema,
});
export type AllowanceReceipt = z.infer<typeof allowanceReceiptSchema>;

/* ---------- Refusals ---------- */

/** The API's existing problem-details body. */
export const adminProblemSchema = z.strictObject({
  type: z.string().max(256),
  title: z.string().max(256),
  status: z.number().int().min(400).max(599),
  code: z.string().max(128),
});
export type AdminProblem = z.infer<typeof adminProblemSchema>;
