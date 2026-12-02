import { libraryQuery, generationFromSql } from './context.js';
import {
  and,
  eq,
} from 'drizzle-orm';
import type {
  Transaction,
} from '@offscreen/db';
import type {
  ArtifactRef,
  ArtifactSummary,
  InvocationId,
  KnowledgeView,
  MemberMetadata,
  MutationReceipt,
  Role,
  Sha256,
  SourceHandle,
  UUID,
} from '../../contracts/index.js';
import {
  parseMemberMetadata,
  parseMemberPath,
  parseTitle,
} from '../../contracts/identity.js';
import type {
  Mutation,
  MutationCandidateRole,
} from '../../contracts/workbench.js';
import type {
  EvidenceTargetFacts,
} from '../../internal/evidence.js';
import {
  libraryActiveArtifact,
  libraryArtifactVersion,
  libraryMemberSlot,
  libraryMemberVersion,
  libraryMutation,
} from '../../persistence/schema.js';
import {
  LibraryError,
} from '../capture.js';

export function artifactSummaryFromVersionRow(
  ref: ArtifactRef,
  row: typeof libraryArtifactVersion.$inferSelect,
): ArtifactSummary {
  const revision = {
    documentId: String(row.documentId),
    revisionId: String(row.revisionId),
    generation: generationFromSql(row.generation),
  };
  if (row.kind === 'scratch') {
    const stored = row.metadata;
    if (typeof stored !== 'object' || stored === null) {
      throw new LibraryError('corrupt');
    }
    const titleValue = (stored as { title?: unknown }).title;
    if (titleValue === undefined) {
      throw new LibraryError('corrupt');
    }
    return {
      kind: 'scratch',
      artifact: ref,
      title: parseTitle(titleValue),
      revision,
    };
  }
  if (row.kind !== 'candidate') {
    throw new LibraryError('corrupt');
  }
  if (row.targetPath === null) {
    throw new LibraryError('corrupt');
  }
  return {
    kind: 'candidate',
    artifact: ref,
    targetPath: row.targetPath,
    baseVersionId:
      row.targetBaseVersionId === null
        ? null
        : (String(row.targetBaseVersionId) as UUID),
    metadata: parseMemberMetadata(row.metadata),
    revision,
  };
}

export async function projectMutationReceipt(
  tx: Transaction,
  stageId: UUID,
  mutationRow: typeof libraryMutation.$inferSelect,
): Promise<MutationReceipt> {
  const invocationId = mutationRow.invocationId as InvocationId;

  if (mutationRow.status === 'discarded') {
    return { disposition: 'discarded', invocationId };
  }

  if (mutationRow.status === 'pending') {
    throw new LibraryError('not-eligible');
  }

  if (
    mutationRow.status === 'refused' ||
    mutationRow.status === 'quarantined'
  ) {
    throw new LibraryError('not-eligible');
  }

  if (mutationRow.status !== 'applied') {
    throw new LibraryError('corrupt');
  }

  if (
    mutationRow.settledFence === null ||
    mutationRow.reservedArtifactId === null ||
    mutationRow.reservedArtifactVersionId === null
  ) {
    throw new LibraryError('corrupt');
  }

  const artifactId = mutationRow.reservedArtifactId as UUID;
  const versionId = mutationRow.reservedArtifactVersionId as UUID;
  const artifactRef: ArtifactRef = { stageId, artifactId, versionId };

  const [pointer] = await libraryQuery(tx)
    .select()
    .from(libraryActiveArtifact)
    .where(
      and(
        eq(libraryActiveArtifact.stageId, stageId),
        eq(libraryActiveArtifact.artifactId, artifactId),
      ),
    );
  if (pointer === undefined || String(pointer.versionId) !== versionId) {
    return { disposition: 'superseded', invocationId };
  }

  const [versionRow] = await libraryQuery(tx)
    .select()
    .from(libraryArtifactVersion)
    .where(
      and(
        eq(libraryArtifactVersion.stageId, stageId),
        eq(libraryArtifactVersion.artifactId, artifactId),
        eq(libraryArtifactVersion.versionId, versionId),
      ),
    );
  if (versionRow === undefined) {
    throw new LibraryError('corrupt');
  }

  return {
    disposition: 'applied',
    invocationId,
    requestDigest: mutationRow.requestDigest as Sha256,
    settledFence: mutationRow.settledFence,
    artifact: artifactSummaryFromVersionRow(artifactRef, versionRow),
  };
}

export async function loadActiveArtifactVersion(
  tx: Transaction,
  stageId: UUID,
  ref: ArtifactRef,
  expectedKind?: 'scratch' | 'candidate',
): Promise<typeof libraryArtifactVersion.$inferSelect> {
  if (ref.stageId !== stageId) {
    throw new LibraryError('not-found');
  }
  const [pointer] = await libraryQuery(tx)
    .select()
    .from(libraryActiveArtifact)
    .where(
      and(
        eq(libraryActiveArtifact.stageId, stageId),
        eq(libraryActiveArtifact.artifactId, ref.artifactId),
      ),
    );
  if (pointer === undefined || String(pointer.versionId) !== ref.versionId) {
    throw new LibraryError('not-found');
  }
  const [versionRow] = await libraryQuery(tx)
    .select()
    .from(libraryArtifactVersion)
    .where(
      and(
        eq(libraryArtifactVersion.stageId, stageId),
        eq(libraryArtifactVersion.artifactId, ref.artifactId),
        eq(libraryArtifactVersion.versionId, ref.versionId),
      ),
    );
  if (versionRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (expectedKind !== undefined && versionRow.kind !== expectedKind) {
    throw new LibraryError('not-eligible');
  }
  return versionRow;
}

export function factsFromStoredMetadata(metadata: unknown): EvidenceTargetFacts {
  const meta = parseMemberMetadata(metadata);
  return { role: meta.role, authority: meta.authority };
}

/** Real persisted metadata columns of library_member_version (typed Drizzle declaration). */

export const MEMBER_VERSION_METADATA_COLUMNS = {
  libraryId: libraryMemberVersion.libraryId,
  slotId: libraryMemberVersion.slotId,
  id: libraryMemberVersion.id,
  title: libraryMemberVersion.title,
  role: libraryMemberVersion.role,
  authority: libraryMemberVersion.authority,
  visibility: libraryMemberVersion.visibility,
  provenance: libraryMemberVersion.provenance,
} as const;

/**
 * Load the exact immutable member version (library_id, id; optionally slot_id) and
 * reconstruct its MemberMetadata from the real columns. Same read, no new lock.
 */

export async function loadMemberVersionMetadata(
  tx: Transaction,
  libraryId: UUID,
  versionId: UUID,
  expectedSlotId?: UUID,
): Promise<ReturnType<typeof parseMemberMetadata>> {
  const rows = await libraryQuery(tx)
    .select(MEMBER_VERSION_METADATA_COLUMNS)
    .from(libraryMemberVersion)
    .where(
      and(
        eq(libraryMemberVersion.libraryId, libraryId),
        eq(libraryMemberVersion.id, versionId),
      ),
    );
  if (rows.length !== 1 || rows[0] === undefined) {
    throw new LibraryError('not-found');
  }
  const row = rows[0] as Record<string, unknown>;
  for (const key of Object.keys(MEMBER_VERSION_METADATA_COLUMNS)) {
    if (!Object.prototype.hasOwnProperty.call(row, key) || row[key] === undefined || row[key] === null) {
      throw new LibraryError('corrupt');
    }
  }
  if (
    String(row.libraryId) !== libraryId ||
    String(row.id) !== versionId ||
    (expectedSlotId !== undefined && String(row.slotId) !== expectedSlotId)
  ) {
    throw new LibraryError('corrupt');
  }
  try {
    return parseMemberMetadata({
      role: row.role,
      authority: row.authority,
      visibility: row.visibility,
      title: row.title,
      provenance: row.provenance,
    });
  } catch {
    throw new LibraryError('corrupt');
  }
}

export async function loadMemberBaseTargetFacts(
  tx: Transaction,
  _stageId: UUID,
  view: KnowledgeView,
  handle: SourceHandle,
): Promise<EvidenceTargetFacts> {
  const meta = await loadMemberVersionMetadata(
    tx,
    view.storyRoot.libraryId as UUID,
    handle.memberVersionId as UUID,
  );
  return { role: meta.role, authority: meta.authority };
}

/** Resolve target facts from the pending mutation's exact immutable base binding. */

export async function resolvePendingTargetFacts(
  tx: Transaction,
  stageId: UUID,
  mutationRow: typeof libraryMutation.$inferSelect,
  mutation: Mutation,
): Promise<EvidenceTargetFacts | null> {
  if (mutation.kind === 'create-candidate') {
    return candidateRoleAuthority(mutation.role);
  }
  if (mutation.kind === 'revise-member') {
    if (mutationRow.baseLibraryId === null || mutationRow.baseMemberVersionId === null) {
      throw new LibraryError('corrupt');
    }
    const meta = await loadMemberVersionMetadata(
      tx,
      mutationRow.baseLibraryId as UUID,
      mutationRow.baseMemberVersionId as UUID,
      mutationRow.baseSlotId === null ? undefined : (mutationRow.baseSlotId as UUID),
    );
    return { role: meta.role, authority: meta.authority };
  }
  if (mutation.kind === 'revise-candidate') {
    if (mutationRow.baseArtifactId === null || mutationRow.baseArtifactVersionId === null) {
      throw new LibraryError('corrupt');
    }
    const [row] = await libraryQuery(tx)
      .select()
      .from(libraryArtifactVersion)
      .where(
        and(
          eq(libraryArtifactVersion.stageId, stageId),
          eq(libraryArtifactVersion.artifactId, mutationRow.baseArtifactId),
          eq(libraryArtifactVersion.versionId, mutationRow.baseArtifactVersionId),
        ),
      );
    if (row === undefined || row.kind !== 'candidate') {
      throw new LibraryError('not-found');
    }
    return factsFromStoredMetadata(row.metadata);
  }
  return null;
}

export function candidateRoleAuthority(
  role: MutationCandidateRole,
): Readonly<{ role: Role; authority: MemberMetadata['authority'] }> {
  if (role === 'private-possibility') {
    return { role: 'private-possibility', authority: 'noncanonical' };
  }
  if (role === 'attributed-lore') {
    return { role: 'lore', authority: 'attributed' };
  }
  return { role: role as Role, authority: 'canon' };
}

function scratchMetadata(title: string): unknown {
  return { title: parseTitle(title) };
}

function candidateMetadataFromMutation(mutation: Mutation): MemberMetadata {
  if (mutation.kind === 'create-candidate') {
    const mapped = candidateRoleAuthority(mutation.role);
    return {
      role: mapped.role,
      authority: mapped.authority,
      visibility: 'storyteller-private',
      title: parseTitle(mutation.title),
      provenance: mutation.provenance,
    };
  }
  if (
    mutation.kind === 'revise-candidate' ||
    mutation.kind === 'revise-member'
  ) {
    return {
      role: 'lore',
      authority: 'canon',
      visibility: 'storyteller-private',
      title: parseTitle(mutation.title),
      provenance: mutation.provenance,
    };
  }
  throw new LibraryError('invalid-input');
}

async function loadMemberSlotPath(
  tx: Transaction,
  libraryId: UUID,
  slotId: UUID,
): Promise<string> {
  const [slot] = await libraryQuery(tx)
    .select({ path: libraryMemberSlot.path })
    .from(libraryMemberSlot)
    .where(
      and(eq(libraryMemberSlot.libraryId, libraryId), eq(libraryMemberSlot.id, slotId)),
    );
  if (slot === undefined) {
    throw new LibraryError('not-found');
  }
  return parseMemberPath(slot.path);
}

type ResolvedArtifactVersionWrite = Readonly<{
  kind: 'scratch' | 'candidate';
  targetPath: string | null;
  targetSlotId: UUID | null;
  targetBaseLibraryId: UUID | null;
  targetBaseSlotId: UUID | null;
  targetBaseVersionId: UUID | null;
  metadata: unknown;
}>;

export async function resolveArtifactVersionWrite(
  tx: Transaction,
  stageId: UUID,
  mutationRow: typeof libraryMutation.$inferSelect,
  mutation: Mutation,
): Promise<ResolvedArtifactVersionWrite> {
  switch (mutation.kind) {
    case 'create-scratch':
      return {
        kind: 'scratch',
        targetPath: null,
        targetSlotId: null,
        targetBaseLibraryId: null,
        targetBaseSlotId: null,
        targetBaseVersionId: null,
        metadata: scratchMetadata(mutation.title),
      };
    case 'revise-scratch': {
      const prior = await loadActiveArtifactVersion(
        tx,
        stageId,
        mutation.artifact,
        'scratch',
      );
      const stored = prior.metadata;
      if (typeof stored !== 'object' || stored === null) {
        throw new LibraryError('corrupt');
      }
      const titleValue = (stored as { title?: unknown }).title;
      if (titleValue === undefined) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'scratch',
        targetPath: null,
        targetSlotId: null,
        targetBaseLibraryId: null,
        targetBaseSlotId: null,
        targetBaseVersionId: null,
        metadata: scratchMetadata(String(titleValue)),
      };
    }
    case 'create-candidate':
      return {
        kind: 'candidate',
        targetPath: parseMemberPath(mutation.path),
        targetSlotId: null,
        targetBaseLibraryId: null,
        targetBaseSlotId: null,
        targetBaseVersionId: null,
        metadata: candidateMetadataFromMutation(mutation),
      };
    case 'revise-member': {
      if (
        mutationRow.baseLibraryId === null ||
        mutationRow.baseSlotId === null ||
        mutationRow.baseMemberVersionId === null
      ) {
        throw new LibraryError('corrupt');
      }
      const path = await loadMemberSlotPath(
        tx,
        mutationRow.baseLibraryId as UUID,
        mutationRow.baseSlotId as UUID,
      );
      const priorMeta = await loadMemberVersionMetadata(
        tx,
        mutationRow.baseLibraryId as UUID,
        mutationRow.baseMemberVersionId as UUID,
        mutationRow.baseSlotId as UUID,
      );
      return {
        kind: 'candidate',
        targetPath: path,
        targetSlotId: mutationRow.baseSlotId as UUID,
        targetBaseLibraryId: mutationRow.baseLibraryId as UUID,
        targetBaseSlotId: mutationRow.baseSlotId as UUID,
        targetBaseVersionId: mutationRow.baseMemberVersionId as UUID,
        metadata: {
          role: priorMeta.role,
          authority: priorMeta.authority,
          visibility: priorMeta.visibility,
          title: parseTitle(mutation.title),
          provenance: mutation.provenance,
        },
      };
    }
    case 'revise-candidate': {
      const prior = await loadActiveArtifactVersion(
        tx,
        stageId,
        mutation.artifact,
        'candidate',
      );
      const priorMeta = parseMemberMetadata(prior.metadata);
      return {
        kind: 'candidate',
        targetPath: prior.targetPath === null ? null : parseMemberPath(prior.targetPath),
        targetSlotId:
          prior.targetSlotId === null ? null : (String(prior.targetSlotId) as UUID),
        targetBaseLibraryId:
          prior.targetBaseLibraryId === null
            ? null
            : (String(prior.targetBaseLibraryId) as UUID),
        targetBaseSlotId:
          prior.targetBaseSlotId === null
            ? null
            : (String(prior.targetBaseSlotId) as UUID),
        targetBaseVersionId:
          prior.targetBaseVersionId === null
            ? null
            : (String(prior.targetBaseVersionId) as UUID),
        metadata: {
          role: priorMeta.role,
          authority: priorMeta.authority,
          visibility: priorMeta.visibility,
          title: parseTitle(mutation.title),
          provenance: mutation.provenance,
        },
      };
    }
    default:
      throw new LibraryError('invalid-input');
  }
}
