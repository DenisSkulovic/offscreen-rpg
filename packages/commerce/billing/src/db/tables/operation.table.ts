import { sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { ts } from './column.table.js';

/**
 * The Checkout Session create an operation sends, with its exact parameters (BIL-55). Rows of the
 * kind 'customer' from an earlier build hold another shape; nothing reads them.
 */
export interface OperationRequest {
  readonly checkout: Stripe.Checkout.SessionCreateParams;
}

/**
 * One Stripe mutation whose outcome can be lost, committed with its key and exact request
 * before it is sent (BIL-55). At most one in flight per account and kind (BIL-7).
 */
export const billingOperation = pgTable(
  'billing_operation',
  {
    id: uuid('id').primaryKey(),
    userId: text('user_id').notNull(),
    kind: text('kind', { enum: ['customer', 'checkout'] }).notNull(),
    state: text('state', {
      enum: ['pending', 'open', 'succeeded', 'failed', 'expired', 'abandoned'],
    }).notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    /** The exact parameters sent, replayed unchanged with the same key. */
    request: jsonb('request').$type<OperationRequest>().notNull(),
    stripeObjectId: text('stripe_object_id'),
    url: text('url'),
    expiresAt: ts('expires_at'),
    /** When a refresh last read its session from Stripe (BIL-191). */
    sessionReadAt: ts('session_read_at'),
    /** Stripe's code for a failed operation; `api_error` on a pending one is left by an earlier build. */
    errorCode: text('error_code'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'billing_operation_kind_check',
      sql`${t.kind} in ('customer', 'checkout')`,
    ),
    check(
      'billing_operation_state_check',
      sql`${t.state} in ('pending', 'open', 'succeeded', 'failed', 'expired', 'abandoned')`,
    ),
    uniqueIndex('billing_operation_in_flight_key')
      .on(t.userId, t.kind)
      .where(sql`state in ('pending', 'open')`),
    index('billing_operation_state_idx').on(t.state, t.createdAt),
    // The unique index above holds only what is in flight (BIL-195).
    index('billing_operation_user_id_idx').on(t.userId),
    index('billing_operation_stripe_object_id_idx').on(t.stripeObjectId),
  ],
);
