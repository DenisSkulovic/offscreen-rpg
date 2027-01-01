import { z } from 'zod';

export type BillingView = z.infer<typeof billingViewSchema>;

/** The account's own membership view (BIL-99); browser-safe, imports only Zod (BIL-127). */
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
  /** An order to end the membership is unfinished (BIL-231); both of the above are then false. */
  membershipEnding: z.boolean(),
  /** A refresh asked Stripe for the subscriptions and did not get them (BIL-112, BIL-169). */
  unconfirmed: z.boolean(),
});
