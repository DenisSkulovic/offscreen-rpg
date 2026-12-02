import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { asc, eq, inArray } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import type { Transaction } from '@offscreen/db';
import type { GrantTuple, KnowledgeView, Purpose } from '../contracts/index.js';
import {
  libraryAttachment,
  libraryAttachmentGrant,
  libraryCollection,
  libraryRelease,
} from '../persistence/schema.js';
import { LibraryError } from '../server/capture.js';
import { loadAttachmentSet } from './selection.js';

/**
 * Private shared current-grant validator (LIB-E1-R04 T02). Not exported from
 * the package entrypoint. Lock rank (SCHEMA 5.1): after external authority
 * locks, BEFORE stage, preparation, receipt and budget row locks. Write mode
 * takes release rows FOR SHARE in ascending release UUID order, then grant
 * rows FOR SHARE in ascending grant UUID order. Read mode issues ordinary
 * SELECTs only (for the existing repeatable-read snapshot).
 */
export type GrantValidationMode = 'read' | 'write';

export type AttachmentRowFacts = Readonly<{
  setId: string;
  id: string;
  purpose: string;
  releaseId: string;
}>;
export type ReleaseRowFacts = Readonly<{
  id: string;
  epoch: number;
  eligibility: string;
  /** Actual reference collection purpose of the admitted release's library. */
  collectionPurpose?: string | null;
}>;
export type GrantRowFacts = Readonly<{
  setId: string;
  attachmentId: string;
  grantId: string;
  epoch: number;
  state: string;
}>;

export function compareUuidAscending(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Sorted, de-duplicated ascending UUID order used for FOR SHARE acquisition. */
export function sortedLockOrder(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort(compareUuidAscending);
}

function refuse(): never {
  throw new LibraryError('not-eligible');
}

/**
 * Pure decision: the rows read for the exact attachment set must correspond
 * one-to-one with the COMPLETE expected reference grant vector.
 * The required purpose is the ACTUAL reference collection purpose of the
 * admitted release (`ReleaseRowFacts.collectionPurpose`); a missing
 * collection purpose refuses. The optional `purposes` map may only add a
 * further constraint, never replace the collection check.
 */
export function assertCompleteGrantVector(
  expected: readonly GrantTuple[],
  rows: Readonly<{
    setId: string;
    attachments: readonly AttachmentRowFacts[];
    releases: readonly ReleaseRowFacts[];
    grants: readonly GrantRowFacts[];
  }>,
  purposes?: ReadonlyMap<string, Purpose>,
): void {
  const expectedIds = new Set<string>();
  for (const tuple of expected) {
    if (expectedIds.has(tuple[0])) {
      refuse(); // duplicated expected tuple
    }
    expectedIds.add(tuple[0]);
  }
  if (rows.attachments.length !== expected.length || rows.grants.length !== expected.length) {
    refuse(); // missing or extra
  }
  const attachmentById = new Map<string, AttachmentRowFacts>();
  for (const row of rows.attachments) {
    if (row.setId !== rows.setId || attachmentById.has(row.id) || !expectedIds.has(row.id)) {
      refuse(); // foreign, duplicated or extra
    }
    attachmentById.set(row.id, row);
  }
  const grantByAttachment = new Map<string, GrantRowFacts>();
  for (const row of rows.grants) {
    if (
      row.setId !== rows.setId ||
      grantByAttachment.has(row.attachmentId) ||
      !expectedIds.has(row.attachmentId)
    ) {
      refuse();
    }
    grantByAttachment.set(row.attachmentId, row);
  }
  const releaseById = new Map<string, ReleaseRowFacts>();
  for (const row of rows.releases) {
    if (releaseById.has(row.id)) {
      refuse();
    }
    releaseById.set(row.id, row);
  }
  for (const tuple of expected) {
    const attachment = attachmentById.get(tuple[0]);
    const grant = grantByAttachment.get(tuple[0]);
    if (attachment === undefined || grant === undefined) {
      refuse();
    }
    const release = releaseById.get(tuple[1]);
    if (attachment.releaseId !== tuple[1] || release === undefined) {
      refuse();
    }
    if (
      release.collectionPurpose === undefined ||
      release.collectionPurpose === null ||
      attachment.purpose !== release.collectionPurpose
    ) {
      refuse();
    }
    if (release.epoch !== tuple[2] || release.eligibility !== 'active') {
      refuse();
    }
    if (grant.grantId !== tuple[3] || grant.epoch !== tuple[4] || grant.state !== 'active') {
      refuse();
    }
    const purpose = purposes?.get(tuple[0]);
    if (purpose !== undefined && attachment.purpose !== purpose) {
      refuse();
    }
  }
  // Release membership must be exactly the releases named by the vector.
  const expectedReleases = new Set<string>(expected.map((tuple) => tuple[1]));
  for (const id of releaseById.keys()) {
    if (!expectedReleases.has(id)) {
      refuse();
    }
  }
}

type GrantQueryTx = NodePgTransaction<
  {
    libraryAttachment: typeof libraryAttachment;
    libraryAttachmentGrant: typeof libraryAttachmentGrant;
    libraryCollection: typeof libraryCollection;
    libraryRelease: typeof libraryRelease;
  },
  ExtractTablesWithRelations<{
    libraryAttachment: typeof libraryAttachment;
    libraryAttachmentGrant: typeof libraryAttachmentGrant;
    libraryCollection: typeof libraryCollection;
    libraryRelease: typeof libraryRelease;
  }>
>;

/**
 * Validate the complete current grant vector for the exact immutable
 * attachment set. Write mode locks release rows then grant rows (FOR SHARE,
 * ascending UUID). Never performs network calls.
 */
export async function validateCurrentGrants(
  tx: Transaction,
  input: Readonly<{
    view: KnowledgeView;
    grants: readonly GrantTuple[];
    mode: GrantValidationMode;
    purposes?: ReadonlyMap<string, Purpose>;
  }>,
): Promise<void> {
  const db = tx as unknown as GrantQueryTx;
  const setRow = await loadAttachmentSet(tx, input.view);
  // Query by the exact attachment SET (not by supplied grant IDs) so unexpected
  // attachment/grant rows are visible to the pure check and refuse.
  const attachments = await db
    .select()
    .from(libraryAttachment)
    .where(eq(libraryAttachment.setId, setRow.id));
  const releaseIds = sortedLockOrder([
    ...input.grants.map((tuple) => tuple[1]),
    ...attachments.map((row) => row.releaseId),
  ]);
  let releases: ReleaseRowFacts[] = [];
  if (releaseIds.length > 0) {
    const releaseQuery = db
      .select()
      .from(libraryRelease)
      .where(inArray(libraryRelease.id, releaseIds))
      .orderBy(asc(libraryRelease.id));
    // Write mode: release rows FOR SHARE first (ascending UUID), then grants.
    const releaseRows = await (input.mode === 'write' ? releaseQuery.for('share') : releaseQuery);
    // Purpose is derived from the admitted release's actual collection
    // (plain SELECT; collection purpose is immutable).
    const libraryIds = [...new Set(releaseRows.map((row) => row.libraryId))];
    const collections =
      libraryIds.length === 0
        ? []
        : await db
            .select()
            .from(libraryCollection)
            .where(inArray(libraryCollection.id, libraryIds));
    const purposeByLibrary = new Map(collections.map((row) => [row.id, row.referencePurpose]));
    releases = releaseRows.map((row) => ({
      id: row.id,
      epoch: row.epoch,
      eligibility: row.eligibility,
      collectionPurpose: purposeByLibrary.get(row.libraryId) ?? null,
    }));
  }
  const grantQuery = db
    .select()
    .from(libraryAttachmentGrant)
    .where(eq(libraryAttachmentGrant.setId, setRow.id))
    .orderBy(asc(libraryAttachmentGrant.grantId));
  const grants: GrantRowFacts[] = await (input.mode === 'write'
    ? grantQuery.for('share')
    : grantQuery);
  assertCompleteGrantVector(input.grants, {
    setId: setRow.id,
    attachments,
    releases,
    grants,
  }, input.purposes);
}

/**
 * Opening has no admitted attachment-grant rows yet: lock the CURRENT selected
 * source release identities FOR SHARE in ascending UUID order and require each
 * to exist and be active. Call only after positive issuer authorization.
 */
export async function lockSelectedReleasesForOpening(
  tx: Transaction,
  releaseIds: readonly string[],
): Promise<void> {
  const db = tx as unknown as GrantQueryTx;
  const ids = sortedLockOrder(releaseIds);
  if (ids.length === 0) {
    return;
  }
  const rows = await db
    .select()
    .from(libraryRelease)
    .where(inArray(libraryRelease.id, ids))
    .orderBy(asc(libraryRelease.id))
    .for('share');
  assertOpeningReleasesActive(ids, rows);
}

export function assertOpeningReleasesActive(
  ids: readonly string[],
  rows: readonly ReleaseRowFacts[],
): void {
  const want = new Set(ids);
  const seen = new Set<string>();
  for (const row of rows) {
    if (!want.has(row.id) || seen.has(row.id) || row.eligibility !== 'active') {
      refuse();
    }
    seen.add(row.id);
  }
  if (seen.size !== want.size) {
    refuse();
  }
}
