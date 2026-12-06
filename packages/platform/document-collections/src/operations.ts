import { createHash } from 'node:crypto';
import type { Database } from '@offscreen/db';
import { and, eq } from 'drizzle-orm';
import {
  collectionGrant,
  collectionOperation,
  documentCollection,
  type GRANT_ROLES,
  type OPERATION_ACTIONS,
  type OPERATION_RESULT_KINDS,
} from './db/tables.js';

/** The native Drizzle client and its native transaction. */
export type Db = Database['db'];
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Reads run on either; writes always run on a transaction. */
export type Executor = Db | Tx;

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
export type NotAvailable = { readonly kind: 'not-available' };
export type Forbidden = { readonly kind: 'forbidden' };
export type Retired = { readonly kind: 'retired' };
export type OperationConflict = { readonly kind: 'operation-conflict' };

/** A non-member and a missing collection are indistinguishable by construction. */
export const NOT_AVAILABLE: NotAvailable = { kind: 'not-available' };
export const FORBIDDEN: Forbidden = { kind: 'forbidden' };
export const RETIRED: Retired = { kind: 'retired' };
export const OPERATION_CONFLICT: OperationConflict = {
  kind: 'operation-conflict',
};

/** PostgreSQL `serialization_failure`. Drizzle wraps the driver error as `cause`. */
export function isSerializationFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { cause } = error as { cause?: unknown };
  const source = (cause ?? error) as { code?: unknown } | null;
  return source?.code === '40001';
}

/**
 * Runs a whole repeatable-read transaction, retrying it once when PostgreSQL reports a
 * serialization failure. A second failure is thrown.
 */
export async function retryOnSerializationFailure<T>(
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isSerializationFailure(error)) throw error;
    return run();
  }
}

/** Versioned canonical digest of an operation's meaning: sorted keys, no whitespace. */
export function canonicalDigest(
  action: OperationAction,
  actor: Actor,
  input: unknown,
): string {
  if (input === undefined) throw new Error('Digest input is undefined');
  return createHash('sha256')
    .update(canonicalJson({ v: 1, action, actor: actor.userId, input }))
    .digest('hex');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (value === undefined) throw new Error('Digest input holds undefined');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value)
    .filter(([, member]) => member !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries
    .map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`)
    .join(',')}}`;
}

export interface LockedRoot {
  readonly id: string;
  readonly mode: string;
  readonly retiredAt: string | null;
  readonly managerScopeId: string | null;
}

/**
 * First statement of every write: serializes grants, edits and editions of one
 * collection (root `FOR UPDATE`). Absent when the collection does not exist.
 */
export async function lockRoot(
  tx: Tx,
  collectionId: string,
): Promise<LockedRoot | undefined> {
  const [root] = await tx
    .select({
      id: documentCollection.id,
      mode: documentCollection.mode,
      retiredAt: documentCollection.retiredAt,
      managerScopeId: documentCollection.managerScopeId,
    })
    .from(documentCollection)
    .where(eq(documentCollection.id, collectionId))
    .for('update');
  return root;
}

/** The actor's current membership role, read fresh inside the caller's transaction. */
export async function readGrantRole(
  executor: Executor,
  collectionId: string,
  userId: string,
): Promise<GrantRole | undefined> {
  const [grant] = await executor
    .select({ role: collectionGrant.role })
    .from(collectionGrant)
    .where(
      and(
        eq(collectionGrant.collectionId, collectionId),
        eq(collectionGrant.userId, userId),
      ),
    );
  return grant === undefined ? undefined : (grant.role as GrantRole);
}

export interface Receipt {
  readonly digest: string;
  readonly resultKind: OperationResultKind;
  readonly resultEdition: number | null;
}

export async function findReceipt(
  tx: Tx,
  collectionId: string,
  operationId: string,
): Promise<Receipt | undefined> {
  const [row] = await tx
    .select({
      digest: collectionOperation.digest,
      resultKind: collectionOperation.resultKind,
      resultEdition: collectionOperation.resultEdition,
    })
    .from(collectionOperation)
    .where(
      and(
        eq(collectionOperation.collectionId, collectionId),
        eq(collectionOperation.operationId, operationId),
      ),
    );
  return row === undefined
    ? undefined
    : {
        digest: row.digest,
        resultKind: row.resultKind as OperationResultKind,
        resultEdition: row.resultEdition,
      };
}

export async function insertReceipt(
  tx: Tx,
  receipt: {
    collectionId: string;
    operationId: string;
    actor: Actor;
    action: OperationAction;
    digest: string;
    resultKind: OperationResultKind;
    resultEdition?: number;
  },
): Promise<void> {
  await tx.insert(collectionOperation).values({
    collectionId: receipt.collectionId,
    operationId: receipt.operationId,
    actorUserId: receipt.actor.userId,
    action: receipt.action,
    digest: receipt.digest,
    resultKind: receipt.resultKind,
    resultEdition: receipt.resultEdition ?? null,
  });
}
