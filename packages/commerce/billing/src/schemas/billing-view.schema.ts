import { z } from 'zod';

/** The account's own membership view (BIL-21); browser-safe, imports only Zod (BIL-28). */
export const billingViewSchema = z.strictObject({
  mode: z.literal('test'),
  membership: z.enum(['member', 'not_member']),
  subscription: z
    .strictObject({
      status: z.string(),
      offer: z.literal('membership-monthly').nullable(),
      currentPeriodEnd: z.iso.datetime().nullable(),
      cancelAtPeriodEnd: z.boolean(),
      endedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  latestInvoice: z
    .strictObject({
      status: z.string().nullable(),
      amountDue: z.number().int(),
      amountPaid: z.number().int(),
      currency: z.string(),
    })
    .nullable(),
  checkoutInProgress: z.boolean(),
  canSubscribe: z.boolean(),
  canManage: z.boolean(),
});

export type BillingView = z.infer<typeof billingViewSchema>;
