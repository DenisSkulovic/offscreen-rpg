import type {
  GRANT_ROLES,
  OPERATION_ACTIONS,
  OPERATION_RESULT_KINDS,
} from '../db/index.js';

export type GrantRole = (typeof GRANT_ROLES)[number];

/** Receipted actions, plus the creation action whose receipt is the root itself. */
export type OperationAction =
  (typeof OPERATION_ACTIONS)[number] | 'create-collection';

export type OperationResultKind = (typeof OPERATION_RESULT_KINDS)[number];

/** The verified session identity; never browser- or model-selected. */
export interface Actor {
  readonly userId: string;
}

/** Outcomes shared by every operation; business refusals are returned, not thrown. */
export interface NotAvailable {
  readonly kind: 'not_available';
}

export interface Forbidden {
  readonly kind: 'forbidden';
}

export interface Retired {
  readonly kind: 'retired';
}

export interface OperationConflict {
  readonly kind: 'operation_conflict';
}

export interface LockedRoot {
  readonly id: string;
  readonly mode: string;
  readonly retiredAt: string | null;
  readonly managerScopeId: string | null;
}

export interface Receipt {
  readonly digest: string;
  readonly resultKind: OperationResultKind;
  readonly resultEdition: number | null;
}

export interface NewReceipt {
  readonly collectionId: string;
  readonly operationId: string;
  readonly actor: Actor;
  readonly action: OperationAction;
  readonly digest: string;
  readonly resultKind: OperationResultKind;
  readonly resultEdition?: number;
}

export interface InvalidInput {
  readonly kind: 'invalid_input';
  readonly issues: readonly string[];
}

/** A non-member and a missing collection are indistinguishable by construction. */
export const NOT_AVAILABLE: NotAvailable = { kind: 'not_available' };

export const FORBIDDEN: Forbidden = { kind: 'forbidden' };

export const RETIRED: Retired = { kind: 'retired' };

export const OPERATION_CONFLICT: OperationConflict = {
  kind: 'operation_conflict',
};
