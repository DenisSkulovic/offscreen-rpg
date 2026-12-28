import type { RootClaim } from '../../collections/collection.types.js';
import type { PreparedBatch, ChangeIssue } from '../editions/changes.types.js';
import type { NotAvailable } from '../../operations/operation.types.js';

/**
 * Trusted manager context, built by the consuming owner after it has verified its own
 * persisted association, actor/task/purpose and live fence. Never browser- or
 * model-supplied; this package does not check who may act for the scope.
 */
export interface ManagerContext {
  readonly scopeId: string;
  /** Audit identity recorded on the root and receipts; never an authority. */
  readonly actorId: string;
}

export type CreateManagedResult =
  | RootClaim
  | { readonly kind: 'invalid_input'; readonly issues: readonly string[] };

/** A validated, hashed candidate; holds exact bodies and hashes for one exact base. */
export interface PreparedManagedEdition {
  readonly scopeId: string;
  readonly actorId: string;
  readonly baseEdition: number;
  readonly digest: string;
  readonly batch: PreparedBatch;
}

export type PrepareManagedResult =
  | { readonly kind: 'ok'; readonly prepared: PreparedManagedEdition }
  | { readonly kind: 'invalid_input'; readonly issues: readonly ChangeIssue[] };

export interface ManagedEdition {
  readonly edition: number;
  readonly title: string;
  readonly createdAt: string;
}

export type ManagedEditionResult =
  ({ readonly kind: 'ok' } & ManagedEdition) | NotAvailable;
