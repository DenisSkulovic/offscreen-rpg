import type { billingOperation } from '../db/tables/billing.table.js';

export type Operation = typeof billingOperation.$inferSelect;
export type Kind = Operation['kind'];

/** What a move out of flight records with the new state. */
export type OperationOutcome = Partial<
  Pick<Operation, 'stripeObjectId' | 'url' | 'expiresAt' | 'errorCode'>
>;
