import { libraryQuery, digestUtf8Canonical } from './context.js';
import {
  and,
  eq,
} from 'drizzle-orm';
import type {
  Transaction,
} from '@offscreen/db';
import type {
  ArtifactRef,
  EvidenceRef,
  KnowledgeView,
  RevisionRef,
  Sha256,
  SourceHandle,
  UUID,
} from '../../contracts/index.js';
import {
  parseEvidenceRef,
  parseKnowledgeView,
  parseRevisionRef,
  parseSourceHandle,
  parseTitle,
} from '../../contracts/identity.js';
import {
  parseArtifactRef,
} from '../../contracts/knowledge.js';
import {
  Mutation,
  MutationRequest,
  parseMutation,
  parseMutationRequest,
} from '../../contracts/workbench.js';
import type {
  EffectAttempt,
  EffectSlot,
  RecoveryKey,
} from '../../internal/effects.js';
import {
  libraryAttachmentSet,
  libraryMutation,
  libraryRoot,
  libraryStage,
} from '../../persistence/schema.js';
import {
  LibraryError,
} from '../capture.js';

export function latestEffectAttempt(slot: EffectSlot): EffectAttempt | undefined {
  return slot.attempts.length === 0 ? undefined : slot.attempts[slot.attempts.length - 1];
}

export function parseMutationPermitState(
  raw: unknown,
  row: typeof libraryMutation.$inferSelect,
): EffectSlot {
  if (!Array.isArray(raw) || raw.length !== 1) {
    throw new LibraryError('corrupt');
  }
  const slot = raw[0] as EffectSlot;
  if (String(slot.originalItemId) !== String(row.invocationId)) {
    throw new LibraryError('corrupt');
  }
  if (slot.originalCanonical !== row.requestCanonical || slot.originalDigest !== row.requestDigest) {
    throw new LibraryError('corrupt');
  }
  return slot;
}

export function maxMutationAttemptCount(slot: EffectSlot): number {
  return slot.attemptCount;
}

export type HeldReceipt = Readonly<{
  originalId: UUID;
  disposition: 'held' | 'quarantined' | 'abandoned';
}>;

export function slotRecoveryKey(slot: EffectSlot): RecoveryKey {
  return {
    originalId: slot.originalItemId,
    expectedRequestDigest: slot.originalDigest,
  };
}

function decodeRevisionTuple(value: unknown): RevisionRef {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new LibraryError('corrupt');
  }
  return parseRevisionRef({
    documentId: String(value[0]),
    revisionId: String(value[1]),
    generation: Number(value[2]),
  });
}

function decodeArtifactTuple(value: unknown): ArtifactRef {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new LibraryError('corrupt');
  }
  return parseArtifactRef({
    stageId: String(value[0]) as UUID,
    artifactId: String(value[1]) as UUID,
    versionId: String(value[2]) as UUID,
  });
}

function decodeViewTuple(value: unknown): KnowledgeView {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new LibraryError('corrupt');
  }
  const storyTuple = value[0];
  const attachmentsTuple = value[1];
  if (!Array.isArray(storyTuple) || storyTuple.length !== 4) {
    throw new LibraryError('corrupt');
  }
  if (!Array.isArray(attachmentsTuple) || attachmentsTuple.length !== 2) {
    throw new LibraryError('corrupt');
  }
  return parseKnowledgeView({
    storyRoot: {
      libraryId: String(storyTuple[0]) as UUID,
      rootId: String(storyTuple[1]) as UUID,
      digest: String(storyTuple[2]) as Sha256,
      format: storyTuple[3],
    },
    attachments: {
      id: String(attachmentsTuple[0]) as UUID,
      digest: String(attachmentsTuple[1]) as Sha256,
    },
  });
}

function decodeHandleTuple(value: unknown): SourceHandle {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new LibraryError('corrupt');
  }
  return parseSourceHandle({
    view: decodeViewTuple(value[0]),
    attachmentId: String(value[1]) as UUID,
    memberVersionId: String(value[2]) as UUID,
  });
}

function decodeStoredProvenance(entries: unknown): readonly EvidenceRef[] {
  if (!Array.isArray(entries)) {
    throw new LibraryError('corrupt');
  }
  return entries.map((entry) => parseEvidenceRef(entry));
}

function decodeStoredMutationOperation(value: unknown): Mutation {
  if (!Array.isArray(value) || value.length === 0) {
    throw new LibraryError('corrupt');
  }
  const kind = value[0];
  switch (kind) {
    case 'create-scratch':
      if (value.length !== 3) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'create-scratch',
        title: parseTitle(value[1]),
        body: String(value[2]),
      };
    case 'revise-scratch':
      if (value.length !== 4) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'revise-scratch',
        artifact: decodeArtifactTuple(value[1]),
        expectedRevision: decodeRevisionTuple(value[2]),
        body: String(value[3]),
      };
    case 'create-candidate':
      if (value.length !== 6) {
        throw new LibraryError('corrupt');
      }
      return parseMutation({
        kind: 'create-candidate',
        path: value[1],
        role: value[2],
        title: value[3],
        provenance: value[4],
        body: value[5],
      }) as Extract<Mutation, { kind: 'create-candidate' }>;
    case 'revise-member':
      if (value.length !== 5) {
        throw new LibraryError('corrupt');
      }
      return parseMutation({
        kind: 'revise-member',
        source: decodeHandleTuple(value[1]),
        title: value[2],
        provenance: value[3],
        body: value[4],
      });
    case 'revise-candidate':
      if (value.length !== 6) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'revise-candidate',
        artifact: decodeArtifactTuple(value[1]),
        expectedRevision: decodeRevisionTuple(value[2]),
        title: parseTitle(value[3]),
        provenance: decodeStoredProvenance(value[4]),
        body: String(value[5]),
      };
    case 'discard':
      if (value.length !== 2) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'discard',
        artifact: decodeArtifactTuple(value[1]),
      };
    default:
      throw new LibraryError('corrupt');
  }
}

export function mutationRequestFromStoredCanonical(
  canonical: string,
  expectedDigest: Sha256,
): MutationRequest {
  if (digestUtf8Canonical(canonical) !== expectedDigest) {
    throw new LibraryError('conflict');
  }
  const tuple = JSON.parse(canonical) as unknown;
  if (!Array.isArray(tuple) || tuple.length !== 6 || tuple[0] !== 'library.mutation.v1') {
    throw new LibraryError('corrupt');
  }
  return parseMutationRequest({
    invocationId: tuple[3],
    expectedFence: tuple[4],
    mutation: decodeStoredMutationOperation(tuple[5]),
  });
}

export function assertMutationEligibleForRecover(slot: EffectSlot): void {
  if (slot.disposition === 'quarantined') {
    throw new LibraryError('conflict');
  }
  const current = latestEffectAttempt(slot);
  if (current === undefined) {
    return;
  }
  if (current.state === 'issued') {
    return;
  }
  if (current.state === 'quarantined') {
    throw new LibraryError('conflict');
  }
  if (current.state === 'verified') {
    return;
  }
  if (current.state !== 'returned' && current.state !== 'retired-unknown') {
    throw new LibraryError('not-eligible');
  }
}

export async function loadKnowledgeViewForStage(
  tx: Transaction,
  stageRow: typeof libraryStage.$inferSelect,
): Promise<KnowledgeView> {
  const [root] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, stageRow.storyLibraryId),
        eq(libraryRoot.id, stageRow.storyRootId),
      ),
    );
  const [setRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentSet)
    .where(eq(libraryAttachmentSet.id, stageRow.attachmentSetId));
  if (root === undefined || setRow === undefined) {
    throw new LibraryError('corrupt');
  }
  if (setRow.storyLibraryId !== stageRow.storyLibraryId) {
    throw new LibraryError('corrupt');
  }
  return parseKnowledgeView({
    storyRoot: {
      libraryId: stageRow.storyLibraryId as UUID,
      rootId: stageRow.storyRootId as UUID,
      digest: root.digest as Sha256,
      format: 'library.root.v1',
    },
    attachments: {
      id: stageRow.attachmentSetId as UUID,
      digest: setRow.digest as Sha256,
    },
  });
}
