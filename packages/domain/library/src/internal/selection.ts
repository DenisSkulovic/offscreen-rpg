import { TextEncoder } from 'node:util';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { and, eq, sql } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import type { Transaction } from '@offscreen/db';
import type { RevisionRef as D01RevisionRef } from '@offscreen/document-versioning';
import type {
  Authority,
  Purpose,
  Role,
  RootRef,
  Sha256,
  SourceHandle,
  Visibility,
} from '../contracts/index.js';
import { isAllowedMetadataTriple, parseSha256 } from '../contracts/identity.js';
import type { NamespaceDescriptorTuple } from './namespace.js';
import {
  libraryAttachment,
  libraryAttachmentGrant,
  libraryAttachmentSet,
  libraryRelease,
  libraryRoot,
  libraryScope,
} from '../persistence/schema.js';
import type { NamespaceConfig, NamespaceRef } from '../server/access.js';
import { commitmentNamespace } from '../server/identity-codec.js';
import type {
  BrowseInput,
  Cursor,
  Descriptor,
  FindInput,
  Page,
} from '../contracts/knowledge.js';
import type {
  GrantTuple,
  KnowledgeView,
  MissionScope,
  UUID,
} from '../contracts/index.js';
import { captureLibraryValue } from '../server/capture.js';
import { LibraryError } from '../server/capture.js';

const textEncoder = new TextEncoder();

export const PAGE_SERIALIZED_BYTE_CAP = 65_536;

export type PrefixRange = Readonly<{
  lower: string | null;
  upper: string | null;
}>;

/** Half-open UTF-8 descendant range for a canonical directory prefix (SCHEMA §3). */
export function prefixDescendantRange(prefix: string): PrefixRange {
  if (prefix === '') {
    return { lower: null, upper: null };
  }
  return { lower: `${prefix}/`, upper: `${prefix}0` };
}

export function grantsTuplesEqual(
  left: readonly GrantTuple[],
  right: readonly GrantTuple[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    for (let field = 0; field < 5; field += 1) {
      if (a[field] !== b[field]) {
        return false;
      }
    }
  }
  return true;
}

export function missionScopesEqual(left: MissionScope, right: MissionScope): boolean {
  return (
    left.ownerId === right.ownerId &&
    left.campaignId === right.campaignId &&
    left.operationId === right.operationId &&
    left.missionId === right.missionId
  );
}

export function knowledgeViewsEqual(left: KnowledgeView, right: KnowledgeView): boolean {
  const a = left.storyRoot;
  const b = right.storyRoot;
  return (
    a.libraryId === b.libraryId &&
    a.rootId === b.rootId &&
    a.digest === b.digest &&
    a.format === b.format &&
    left.attachments.id === right.attachments.id &&
    left.attachments.digest === right.attachments.digest
  );
}

export function cursorMatchesBrowseRequest(
  cursor: Cursor,
  scope: MissionScope,
  view: KnowledgeView,
  input: BrowseInput,
  grants: readonly GrantTuple[],
): boolean {
  return (
    cursor.format === 'library.cursor.v1' &&
    missionScopesEqual(cursor.scope, scope) &&
    knowledgeViewsEqual(cursor.view, view) &&
    cursor.attachmentId === input.attachmentId &&
    cursor.prefix === (input.prefix ?? '') &&
    cursor.query === null &&
    cursor.limit === input.limit &&
    grantsTuplesEqual(cursor.grants, grants)
  );
}

export function cursorMatchesFindRequest(
  cursor: Cursor,
  scope: MissionScope,
  view: KnowledgeView,
  input: FindInput,
  grants: readonly GrantTuple[],
): boolean {
  return (
    cursor.format === 'library.cursor.v1' &&
    missionScopesEqual(cursor.scope, scope) &&
    knowledgeViewsEqual(cursor.view, view) &&
    cursor.attachmentId === input.attachmentId &&
    cursor.prefix === (input.prefix ?? '') &&
    cursor.query === input.query &&
    cursor.limit === input.limit &&
    grantsTuplesEqual(cursor.grants, grants)
  );
}

function pageSerializedByteLength(page: Page): number {
  const json = JSON.stringify(page);
  return textEncoder.encode(json).length;
}

/**
 * Truncate descriptors to the longest leading prefix whose serialized Page fits the byte cap,
 * including a continuation cursor when entries are omitted.
 */
export function fitPageToSerializedByteCap(input: Readonly<{
  entries: readonly Descriptor[];
  hasMoreFromQuery: boolean;
  buildContinuation: (lastPath: string) => Cursor;
}>): Page {
  const { entries, hasMoreFromQuery, buildContinuation } = input;
  if (entries.length === 0) {
    return { entries: [], continuation: null };
  }

  const total = entries.length;
  for (let count = total; count >= 1; count -= 1) {
    const slice = entries.slice(0, count);
    const omitted =
      hasMoreFromQuery || count < total;
    const continuation = omitted
      ? buildContinuation(slice[count - 1]!.path)
      : null;
    const page: Page = { entries: slice, continuation };
    if (pageSerializedByteLength(page) <= PAGE_SERIALIZED_BYTE_CAP) {
      return page;
    }
  }

  const single: Page = {
    entries: [entries[0]!],
    continuation: buildContinuation(entries[0]!.path),
  };
  if (pageSerializedByteLength(single) <= PAGE_SERIALIZED_BYTE_CAP) {
    return single;
  }

  throw new LibraryError('limit-exceeded');
}

/** Validate page shape against capture rules without exceeding cap (for descriptor construction). */
export function assertDescriptorCapturable(descriptor: Descriptor): void {
  captureLibraryValue(descriptor, PAGE_SERIALIZED_BYTE_CAP);
}

export function sortGrantAttachmentIds(grants: readonly GrantTuple[]): UUID[] {
  return [...grants.map((grant) => grant[0])].sort((left, right) => {
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
const GENERATION_MAX = 9_007_199_254_740_991n;

type SelectionPersistenceSchema = {
  libraryAttachment: typeof libraryAttachment;
  libraryAttachmentGrant: typeof libraryAttachmentGrant;
  libraryAttachmentSet: typeof libraryAttachmentSet;
  libraryRelease: typeof libraryRelease;
  libraryRoot: typeof libraryRoot;
  libraryScope: typeof libraryScope;
};

type LibraryQueryTx = NodePgTransaction<
  SelectionPersistenceSchema,
  ExtractTablesWithRelations<SelectionPersistenceSchema>
>;

function libraryQuery(tx: Transaction): LibraryQueryTx {
  return tx as unknown as LibraryQueryTx;
}

export type ResolvedShelf =
  | Readonly<{
      kind: 'story';
      attachmentId: UUID;
      libraryId: UUID;
      root: RootRef;
      ordinal: number;
    }>
  | Readonly<{
      kind: 'reference';
      attachmentId: UUID;
      alias: string;
      purpose: Purpose;
      libraryId: UUID;
      root: RootRef;
      ordinal: number;
      releaseId: UUID;
      label: string;
    }>;

export type MembershipRow = Readonly<{
  path: string;
  slotId: UUID;
  scopeId: UUID;
  documentId: UUID;
  versionId: UUID;
  revisionId: string;
  generation: bigint;
  title: string;
  role: Role;
  authority: Authority;
  visibility: Visibility;
}>;

export function viewsMatch(expected: KnowledgeView, actual: KnowledgeView): boolean {
  return (
    expected.storyRoot.libraryId === actual.storyRoot.libraryId &&
    expected.storyRoot.rootId === actual.storyRoot.rootId &&
    expected.storyRoot.digest === actual.storyRoot.digest &&
    expected.storyRoot.format === actual.storyRoot.format &&
    expected.attachments.id === actual.attachments.id &&
    expected.attachments.digest === actual.attachments.digest
  );
}

export function assertHandleView(handle: SourceHandle, view: KnowledgeView): void {
  if (!viewsMatch(view, handle.view)) {
    throw new LibraryError('invalid-input');
  }
}

export type SelectedMember = Readonly<{
  row: MembershipRow;
  libraryId: UUID;
  ordinal: number;
  attachmentId: UUID;
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: D01RevisionRef;
}>;

export async function loadScopeNamespace(
  tx: Transaction,
  scopeId: UUID,
  namespaces: readonly NamespaceConfig[],
): Promise<Readonly<{ namespaceRef: NamespaceRef; descriptor: NamespaceDescriptorTuple }>> {
  const matches = namespaces.filter((entry) => entry.scopeId === scopeId);
  if (matches.length !== 1) {
    throw new LibraryError('conflict');
  }
  const config = matches[0]!;
  const commitment = commitmentNamespace({
    deploymentId: config.deploymentId,
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
  });
  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, scopeId));
  if (
    scope === undefined ||
    scope.namespaceDescriptor !== commitment.canonical ||
    scope.deploymentId !== config.deploymentId ||
    scope.bucket !== config.bucket ||
    scope.namespaceDigest !== commitment.digest
  ) {
    throw new LibraryError('conflict');
  }
  return {
    namespaceRef: {
      storageScopeId: scopeId,
      namespaceDigest: commitment.digest,
    },
    descriptor: JSON.parse(scope.namespaceDescriptor) as NamespaceDescriptorTuple,
  };
}

export async function selectMemberAtOrdinal(
  tx: Transaction,
  libraryId: UUID,
  ordinal: number,
  memberVersionId: UUID,
  attachmentId: UUID,
  namespaces: readonly NamespaceConfig[],
): Promise<SelectedMember> {
  const supplied = await libraryQuery(tx).execute(sql`
    SELECT
      s.path,
      s.id AS slot_id,
      s.scope_id,
      s.document_id,
      s.born_ordinal,
      v.id AS version_id,
      v.revision_id,
      v.generation,
      v.title,
      v.role,
      v.authority,
      v.visibility
    FROM library_member_version v
    INNER JOIN library_member_slot s
      ON s.library_id = v.library_id
      AND s.id = v.slot_id
      AND s.scope_id = v.scope_id
      AND s.document_id = v.document_id
    WHERE v.library_id = ${libraryId}
      AND v.id = ${memberVersionId}
  `);
  const suppliedRows = supplied.rows as Array<Record<string, unknown>>;
  if (suppliedRows.length !== 1 || suppliedRows[0] === undefined) {
    throw new LibraryError('not-found');
  }
  const suppliedRow = suppliedRows[0]!;

  const newest = await libraryQuery(tx).execute(sql`
  SELECT v.id AS version_id
  FROM library_member_slot s
  LEFT JOIN LATERAL (
    SELECT id
    FROM library_member_version v
    WHERE v.library_id = s.library_id
      AND v.slot_id = s.id
      AND v.ordinal <= ${ordinal}
    ORDER BY v.ordinal DESC
    LIMIT 1
  ) v ON true
  WHERE s.library_id = ${libraryId}
    AND s.id = ${suppliedRow.slot_id}
    AND s.born_ordinal <= ${ordinal}
  `);
  const newestRows = newest.rows as Array<Record<string, unknown>>;
  if (newestRows.length !== 1 || newestRows[0] === undefined) {
    throw new LibraryError('corrupt');
  }
  assertSuppliedVersionIsNewest(newestRows[0].version_id, suppliedRow.version_id);

  const row: MembershipRow = {
    path: String(suppliedRow.path),
    slotId: String(suppliedRow.slot_id) as UUID,
    scopeId: String(suppliedRow.scope_id) as UUID,
    documentId: String(suppliedRow.document_id) as UUID,
    versionId: String(suppliedRow.version_id) as UUID,
    revisionId: String(suppliedRow.revision_id),
    generation: BigInt(String(suppliedRow.generation)),
    title: String(suppliedRow.title),
    role: String(suppliedRow.role) as Role,
    authority: String(suppliedRow.authority) as Authority,
    visibility: String(suppliedRow.visibility) as Visibility,
  };

  if (!isAllowedMetadataTriple(row.role, row.authority, row.visibility)) {
    throw new LibraryError('not-eligible');
  }

  const namespace = await loadScopeNamespace(tx, row.scopeId, namespaces);
  const d01Ref: D01RevisionRef = {
    documentId: row.documentId,
    revisionId: revisionIdFromSql(row.revisionId),
    generation: generationFromSql(row.generation),
  };

  return {
    row,
    libraryId,
    ordinal,
    attachmentId,
    namespaceRef: namespace.namespaceRef,
    descriptor: namespace.descriptor,
    d01Ref,
  };
}

export type SelectedEvidenceMember = Readonly<{
  member: SelectedMember;
  shelfKind: 'story' | 'reference';
  /** Selected shelf root identity (library, root id, digest, format). */
  root: RootRef;
  /** Attachment purpose for reference shelves; null for the Story shelf. */
  purpose: Purpose | null;
}>;

/**
 * Pure decision: the supplied version must be exactly the newest version of its
 * slot at or before the captured root ordinal (no latest-release fallback).
 */
export function assertSuppliedVersionIsNewest(
  newestVersionId: unknown,
  suppliedVersionId: unknown,
): void {
  if (newestVersionId === undefined || newestVersionId === null) {
    throw new LibraryError('corrupt');
  }
  if (String(newestVersionId) !== String(suppliedVersionId)) {
    throw new LibraryError('not-found');
  }
}

/** Pure decision: release identity, epoch and active state must match the captured grant tuple. */
export function assertReleaseMatchesGrant(
  release: Readonly<{ id: string; epoch: number; eligibility: string }>,
  grant: GrantTuple,
): void {
  if (release.id !== grant[1] || release.epoch !== grant[2]) {
    throw new LibraryError('not-eligible');
  }
  if (release.eligibility === 'withdrawn') {
    throw new LibraryError('not-eligible');
  }
}

/** Pure decision: attachment grant ID, epoch and active state must match the captured tuple. */
export function assertGrantRowMatches(
  grantRow: Readonly<{ grantId: string; epoch: number; state: string }>,
  grant: GrantTuple,
): void {
  if (
    grantRow.grantId !== grant[3] ||
    grantRow.epoch !== grant[4] ||
    grantRow.state !== 'active'
  ) {
    throw new LibraryError('not-eligible');
  }
}

/**
 * Shared exact selected-membership selector (no body I/O). Matches the whole
 * handle view, resolves the attachment through the captured set, selects the
 * Story root or the exact immutable release root with grant fencing, requires
 * the supplied version to be the newest at or before that root ordinal, then
 * resolves the member's OWN namespace descriptor.
 */
export async function selectEvidenceMember(
  tx: Transaction,
  input: Readonly<{
    view: KnowledgeView;
    grants: readonly GrantTuple[];
    handle: SourceHandle;
    namespaces: readonly NamespaceConfig[];
  }>,
): Promise<SelectedEvidenceMember> {
  assertHandleView(input.handle, input.view);
  const shelf = await resolveShelf(tx, input.view, input.grants, input.handle.attachmentId);
  const member = await selectMemberAtOrdinal(
    tx,
    shelf.libraryId,
    shelf.ordinal,
    input.handle.memberVersionId,
    input.handle.attachmentId,
    input.namespaces,
  );
  return {
    member,
    shelfKind: shelf.kind,
    root: shelf.root,
    purpose: shelf.kind === 'reference' ? shelf.purpose : null,
  };
}

export async function selectMissionMember(
  tx: Transaction,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  handle: SourceHandle,
  namespaces: readonly NamespaceConfig[],
): Promise<SelectedMember> {
  return (await selectEvidenceMember(tx, { view, grants, handle, namespaces })).member;
}

export function membersMatch(left: SelectedMember, right: SelectedMember): boolean {
  return (
    left.libraryId === right.libraryId &&
    left.ordinal === right.ordinal &&
    left.attachmentId === right.attachmentId &&
    left.row.versionId === right.row.versionId &&
    left.row.slotId === right.row.slotId &&
    left.row.documentId === right.row.documentId &&
    left.row.revisionId === right.row.revisionId &&
    left.row.generation === right.row.generation &&
    left.namespaceRef.storageScopeId === right.namespaceRef.storageScopeId &&
    left.namespaceRef.namespaceDigest === right.namespaceRef.namespaceDigest
  );
}

export function revisionIdFromSql(value: string): Sha256 {
  try {
    return parseSha256(value);
  } catch {
    throw new LibraryError('corrupt');
  }
}

export function generationFromSql(value: bigint): number {
  if (value < 1n || value > GENERATION_MAX) {
    throw new LibraryError('corrupt');
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new LibraryError('corrupt');
  }
  return Number(value);
}

export function rootRefFromRow(
  libraryId: UUID,
  row: typeof libraryRoot.$inferSelect,
): RootRef {
  if (row.format !== 'library.root.v1') {
    throw new LibraryError('corrupt');
  }
  return {
    libraryId,
    rootId: row.id as UUID,
    digest: row.digest as Sha256,
    format: 'library.root.v1',
  };
}

export async function loadAttachmentSet(
  tx: Transaction,
  view: KnowledgeView,
): Promise<typeof libraryAttachmentSet.$inferSelect> {
  const [setRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentSet)
    .where(
      and(
        eq(libraryAttachmentSet.id, view.attachments.id),
        eq(libraryAttachmentSet.digest, view.attachments.digest),
      ),
    );
  if (setRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (setRow.storyLibraryId !== view.storyRoot.libraryId) {
    throw new LibraryError('conflict');
  }
  return setRow;
}

export async function loadRootOrdinal(
  tx: Transaction,
  libraryId: UUID,
  root: RootRef,
): Promise<{ row: typeof libraryRoot.$inferSelect; ordinal: number }> {
  const [row] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, libraryId),
        eq(libraryRoot.id, root.rootId),
        eq(libraryRoot.digest, root.digest),
        eq(libraryRoot.format, 'library.root.v1'),
      ),
    );
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  return { row, ordinal: row.ordinal };
}

export async function resolveShelf(
  tx: Transaction,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  attachmentId: UUID,
): Promise<ResolvedShelf> {
  const setRow = await loadAttachmentSet(tx, view);

  if (attachmentId === setRow.storyAttachmentId) {
    if (
      view.storyRoot.libraryId !== setRow.storyLibraryId ||
      view.storyRoot.format !== 'library.root.v1'
    ) {
      throw new LibraryError('conflict');
    }
    const { row, ordinal } = await loadRootOrdinal(tx, view.storyRoot.libraryId, view.storyRoot);
    return {
      kind: 'story',
      attachmentId: setRow.storyAttachmentId as UUID,
      libraryId: view.storyRoot.libraryId,
      root: rootRefFromRow(view.storyRoot.libraryId, row),
      ordinal,
    };
  }

  const [attachmentRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachment)
    .where(
      and(eq(libraryAttachment.setId, setRow.id), eq(libraryAttachment.id, attachmentId)),
    );
  if (attachmentRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (attachmentRow.setId !== setRow.id) {
    throw new LibraryError('not-found');
  }

  const grantTuple = grants.find((grant) => grant[0] === attachmentId);
  if (grantTuple === undefined) {
    throw new LibraryError('not-eligible');
  }

  const [releaseRow] = await libraryQuery(tx)
    .select()
    .from(libraryRelease)
    .where(eq(libraryRelease.id, attachmentRow.releaseId));
  if (releaseRow === undefined) {
    throw new LibraryError('not-found');
  }
  assertReleaseMatchesGrant(releaseRow, grantTuple);

  const [rootRow] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, releaseRow.libraryId),
        eq(libraryRoot.ordinal, releaseRow.ordinal),
        eq(libraryRoot.id, releaseRow.rootId),
      ),
    );
  if (rootRow === undefined) {
    throw new LibraryError('corrupt');
  }

  const [grantRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentGrant)
    .where(
      and(
        eq(libraryAttachmentGrant.setId, setRow.id),
        eq(libraryAttachmentGrant.attachmentId, attachmentId),
      ),
    );
  if (grantRow === undefined) {
    throw new LibraryError('not-found');
  }
  assertGrantRowMatches(grantRow, grantTuple);

  const root = rootRefFromRow(releaseRow.libraryId as UUID, rootRow);
  return {
    kind: 'reference',
    attachmentId: attachmentId,
    alias: attachmentRow.alias,
    purpose: attachmentRow.purpose as Purpose,
    libraryId: releaseRow.libraryId as UUID,
    root,
    ordinal: releaseRow.ordinal,
    releaseId: releaseRow.id as UUID,
    label: releaseRow.label,
  };
}
