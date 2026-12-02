import {
  createHash,
} from 'node:crypto';
import type {
  ExtractTablesWithRelations,
} from 'drizzle-orm';
import {
  eq,
} from 'drizzle-orm';
import type {
  NodePgTransaction,
} from 'drizzle-orm/node-postgres';
import { DatabaseTransactionError, type Database, type Transaction } from '@offscreen/db';
import type {
  EvidenceRef,
  GrantTuple,
  InvocationId,
  KnowledgeView,
  MissionScope,
  Sha256,
  UUID,
} from '../../contracts/index.js';
import type {
  Mutation,
  MutationRequest,
} from '../../contracts/workbench.js';
import type {
  ConfirmedRevisionRef,
} from '../../internal/effects.js';
import {
  isConsultationEvidence,
} from '../../internal/evidence.js';
import type {
  NamespaceResolver,
} from '../../internal/namespace.js';
import {
  libraryActiveArtifact,
  libraryArtifactVersion,
  libraryAttachmentSet,
  libraryBudgetCharge,
  libraryMemberSlot,
  libraryMemberVersion,
  libraryMutation,
  libraryScope,
  librarySeal,
  libraryStage,
} from '../../persistence/schema.js';
import type {
  AuthorityPort,
  EligibleBinding,
  ExecutorContext,
  InvocationBinding,
  NamespaceConfig,
} from '../access.js';
import {
  LibraryError,
} from '../capture.js';
import {
  mutationCommitment,
} from '../identity-codec.js';

export const MUTATION_REQUEST_BYTE_CAP = 128 * 1024;

export const MAX_SEAL_SELECTED_ARTIFACTS = 8;

export const MAX_SEAL_DISTINCT_CONSULTATIONS = 32;

const GENERATION_MAX = 9_007_199_254_740_991n;

type WorkbenchPersistenceSchema = {
  libraryActiveArtifact: typeof libraryActiveArtifact;
  libraryArtifactVersion: typeof libraryArtifactVersion;
  libraryAttachmentSet: typeof libraryAttachmentSet;
  libraryBudgetCharge: typeof libraryBudgetCharge;
  libraryMemberSlot: typeof libraryMemberSlot;
  libraryMemberVersion: typeof libraryMemberVersion;
  libraryMutation: typeof libraryMutation;
  libraryScope: typeof libraryScope;
  librarySeal: typeof librarySeal;
  libraryStage: typeof libraryStage;
};

type LibraryQueryTx = NodePgTransaction<
  WorkbenchPersistenceSchema,
  ExtractTablesWithRelations<WorkbenchPersistenceSchema>
>;

export function libraryQuery(tx: Transaction): LibraryQueryTx {
  return tx as unknown as LibraryQueryTx;
}

export type WorkbenchDependencies = Readonly<{
  database: Database;
  authority: AuthorityPort;
  namespaces: readonly NamespaceConfig[];
  resolver: NamespaceResolver;
  executor: ExecutorContext;
}>;

export type MutationDispatchResult = Readonly<{
  invocationId: InvocationId;
  requestDigest: Sha256;
  permitId: UUID;
  attemptNumber: 1 | 2;
  confirmedRevision: ConfirmedRevisionRef;
  /** Verified evidence-snapshot digest (empty-evidence digest when no consultations). */
  evidenceSnapshotDigest: Sha256;
}>;

export const QUARANTINE_DOCUMENT_VERSIONING_CODES = new Set([
  'invalid-input',
  'conflict',
  'parent-mismatch',
  'incompatible-content',
  'identity-conflict',
  'corrupt',
  'too-large',
]);

export type WorkbenchBoundMission = Readonly<{
  scope: MissionScope;
  view: KnowledgeView;
}>;

export function digestUtf8Canonical(canonical: string): Sha256 {
  return createHash('sha256').update(canonical).digest('hex') as Sha256;
}

export function propagateTransactionError(error: unknown): never {
  if (error instanceof LibraryError) {
    throw error;
  }
  if (error instanceof DatabaseTransactionError && error.category === 'commit-unknown') {
    throw new LibraryError('uncertain');
  }
  throw error;
}

export function missionScopeEqual(left: MissionScope, right: MissionScope): boolean {
  return (
    left.ownerId === right.ownerId &&
    left.campaignId === right.campaignId &&
    left.operationId === right.operationId &&
    left.missionId === right.missionId
  );
}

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

export function grantsEqual(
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

export function grantTuplesFromStageRow(
  row: typeof libraryStage.$inferSelect,
): GrantTuple[] {
  const stored = row.capturedGrantTuples;
  if (!Array.isArray(stored)) {
    throw new LibraryError('corrupt');
  }
  return stored as GrantTuple[];
}

export function generationFromSql(value: bigint): number {
  if (value < 1n || value > GENERATION_MAX) {
    throw new LibraryError('corrupt');
  }
  const asNumber = Number(value);
  if (!Number.isSafeInteger(asNumber)) {
    throw new LibraryError('corrupt');
  }
  return asNumber;
}

export type CapturedMissionMutationInput = Readonly<{
  scope: MissionScope;
  view: KnowledgeView;
  request: MutationRequest;
}>;

export function mutationRequestCommitment(
  scope: MissionScope,
  stageId: UUID,
  request: MutationRequest,
): Readonly<{ canonical: string; digest: Sha256 }> {
  const commitment = mutationCommitment(scope, stageId, request);
  return { canonical: commitment.canonical, digest: commitment.digest };
}

export function assertInvocationBinding(
  binding: InvocationBinding,
  scope: MissionScope,
  stageId: UUID,
  canonical: string,
  digest: Sha256,
  request: MutationRequest,
): void {
  if (!missionScopeEqual(binding.scope, scope)) {
    throw new LibraryError('not-eligible');
  }
  if (binding.stageId !== stageId) {
    throw new LibraryError('not-eligible');
  }
  if (binding.invocationId !== request.invocationId) {
    throw new LibraryError('not-eligible');
  }
  if (binding.requestDigest !== digest) {
    throw new LibraryError('not-eligible');
  }
  if (binding.expectedFence !== request.expectedFence) {
    throw new LibraryError('not-eligible');
  }
}

export function assertEligibleRunning(binding: EligibleBinding, scope: MissionScope, view: KnowledgeView): void {
  if (binding.phase !== 'running') {
    throw new LibraryError('not-eligible');
  }
  if (!missionScopeEqual(binding.reservation.scope, scope)) {
    throw new LibraryError('conflict');
  }
  if (!viewsMatch(binding.view, view)) {
    throw new LibraryError('conflict');
  }
  if (!grantsEqual(binding.grants, binding.reservation.base.grants)) {
    throw new LibraryError('conflict');
  }
}

export function consultationIds(provenance: readonly EvidenceRef[]): UUID[] {
  const ids: UUID[] = [];
  for (const entry of provenance) {
    if (!isConsultationEvidence(entry)) {
      continue;
    }
    ids.push(entry.consultationId);
  }
  return ids;
}

export function mutationProvenance(mutation: Mutation): readonly EvidenceRef[] {
  if (
    mutation.kind === 'create-scratch' ||
    mutation.kind === 'revise-scratch' ||
    mutation.kind === 'discard'
  ) {
    return [];
  }
  return mutation.provenance;
}

export async function assertNamespaceBinding(
  tx: Transaction,
  stageScopeId: UUID,
  namespaceDigest: Sha256,
): Promise<void> {
  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, stageScopeId));
  if (scope === undefined) {
    throw new LibraryError('corrupt');
  }
  if (scope.namespaceDigest !== namespaceDigest) {
    throw new LibraryError('conflict');
  }
}

export function distinctConsultationIdsFromEvidence(
  evidenceLists: readonly (readonly EvidenceRef[])[],
): UUID[] {
  const seen = new Set<string>();
  const ids: UUID[] = [];
  for (const list of evidenceLists) {
    for (const entry of list) {
      if (!isConsultationEvidence(entry)) {
        continue;
      }
      const key = entry.consultationId;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      ids.push(key);
    }
  }
  return ids;
}
