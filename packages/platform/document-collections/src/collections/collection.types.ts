import type {
  Forbidden,
  InvalidInput,
  NotAvailable,
  OperationConflict,
  OperationAction,
  OperationResultKind,
  Retired,
} from '../operations/operation.types.js';

/** A root to claim; its creator and creation operation id are the creation receipt. */
export interface NewRoot {
  readonly creatorUserId: string;
  readonly creationOperationId: string;
  readonly creationDigest: string;
  readonly mode: 'ordinary' | 'managed';
  readonly managerScopeId?: string;
}

export type RootClaim =
  | {
      readonly kind: 'created';
      readonly collectionId: string;
      readonly replayed: boolean;
    }
  | OperationConflict;

export type CreateCollectionResult = RootClaim | InvalidInput;

export type OwnerWriteResult<K extends OperationResultKind> =
  | { readonly kind: K; readonly replayed: boolean }
  | NotAvailable
  | Forbidden
  | OperationConflict;

export interface OwnerWrite<K extends OperationResultKind> {
  readonly action: OperationAction;
  readonly collectionId: string;
  readonly operationId: string;
  readonly digest: string;
  /** The result kinds this action records; a receipt of another kind conflicts. */
  readonly kinds: readonly K[];
}

export type GrantKind =
  'grant-added' | 'grant-role-changed' | 'grant-unchanged' | 'grant-revoked';

export interface LastOwner {
  readonly kind: 'last_owner';
}

export type GrantResult =
  OwnerWriteResult<GrantKind> | LastOwner | Retired | InvalidInput;

export type RetireResult =
  OwnerWriteResult<'collection-retired' | 'unchanged'> | InvalidInput;
export type RestoreResult =
  OwnerWriteResult<'collection-restored' | 'unchanged'> | InvalidInput;

export interface LeftCollections {
  /** How many shared or public collections this call took the account out of. */
  readonly left: number;
  /** Whether such collections remain for a next call. */
  readonly more: boolean;
  /** How many private collections have the account as their only member. */
  readonly onlyMemberOf: number;
}
