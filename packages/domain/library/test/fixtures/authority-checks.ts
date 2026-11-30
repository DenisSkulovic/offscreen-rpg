import type { OpeningBinding, ReferenceBinding } from '@offscreen/library/server';
import { LibraryError } from '@offscreen/library/server';

type Permission = ReferenceBinding['permission'];
type Issuer = OpeningBinding['attachments'][number]['issuer'];

/**
 * Pure (database-free) decision functions for fixture permission authority.
 * Each refuses with not-eligible; none returns captured data as current authority.
 */

export type StoredPermissionRow = Readonly<{
  id: string;
  ownerId: string;
  permissionKind: string;
  purpose: string;
  collectionId: string;
  releaseId: string | null;
  reservedCollectionId: string | null;
  enabled: boolean;
  epoch: number;
}>;

function refuse(): never {
  throw new LibraryError('not-eligible');
}

/** Validate the exact positive ATTACH row for a captured issuer. Returns the verified current permission. */
export function validateAttachPermissionRow(
  captured: Issuer,
  row: StoredPermissionRow | null,
  expected: Readonly<{ ownerId: string; reservedCollectionId: string }>,
): Permission {
  if (
    row === null ||
    row.permissionKind !== 'attach' ||
    !row.enabled ||
    row.id !== captured.permissionId ||
    row.ownerId !== expected.ownerId ||
    captured.ownerId !== expected.ownerId ||
    row.purpose !== captured.purpose ||
    row.collectionId !== captured.libraryId ||
    row.releaseId !== captured.releaseId ||
    row.reservedCollectionId !== expected.reservedCollectionId ||
    !Number.isInteger(row.epoch) ||
    row.epoch < 1 ||
    row.epoch !== captured.epoch
  ) {
    refuse();
  }
  return {
    permissionId: captured.permissionId,
    epoch: row.epoch,
    ownerId: captured.ownerId,
    libraryId: captured.libraryId,
    purpose: captured.purpose,
  };
}

/** Validate the exact positive AUTHOR row for a captured permission. */
export function validateAuthorPermissionRow(
  captured: Permission,
  row: StoredPermissionRow | null,
  expected: Readonly<{ ownerId: string }>,
): Permission {
  if (
    row === null ||
    row.permissionKind !== 'author' ||
    !row.enabled ||
    row.id !== captured.permissionId ||
    row.ownerId !== expected.ownerId ||
    captured.ownerId !== expected.ownerId ||
    row.purpose !== captured.purpose ||
    row.collectionId !== captured.libraryId ||
    row.releaseId !== null ||
    row.reservedCollectionId !== null ||
    !Number.isInteger(row.epoch) ||
    row.epoch < 1 ||
    row.epoch !== captured.epoch
  ) {
    refuse();
  }
  return {
    permissionId: captured.permissionId,
    epoch: row.epoch,
    ownerId: captured.ownerId,
    libraryId: captured.libraryId,
    purpose: captured.purpose,
  };
}

/** Sorted, de-duplicated permission UUIDs (lock order); duplicate captured IDs with differing identity refuse. */
export function sortedPermissionLockOrder(issuers: readonly Issuer[]): readonly string[] {
  const byId = new Map<string, Issuer>();
  for (const issuer of issuers) {
    const prior = byId.get(issuer.permissionId);
    if (prior !== undefined && JSON.stringify(prior) !== JSON.stringify(issuer)) {
      refuse();
    }
    byId.set(issuer.permissionId, issuer);
  }
  return [...byId.keys()].sort();
}

/** The trusted synthetic actor must be a non-empty string supplied by composition, never by operation arguments. */
export function assertTrustedActor(actor: unknown): string {
  if (typeof actor !== 'string' || actor.length === 0) {
    throw new LibraryError('invalid-input');
  }
  return actor;
}

/** Intent/binding actor must equal the trusted actor. */
export function assertActorOwns(actor: string, ownerId: string): void {
  if (actor !== ownerId) {
    refuse();
  }
}
