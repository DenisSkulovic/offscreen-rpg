import { createHash } from 'node:crypto';
import { TextEncoder } from 'node:util';
import {
  type AccountId,
  type AttachmentSetRef,
  type BodyRef,
  type ClientKey,
  type EvidenceRef,
  type GrantTuple,
  type KnowledgeView,
  type MemberMetadata,
  type MissionScope,
  type PreparedRef,
  type ResultRef,
  type RevisionRef,
  type RootRef,
  type Sha256,
  type SourceHandle,
  type StageSealRef,
  type UUID,
  parseAccountId,
  parseBodyRef,
  parseClientKey,
  parseGrantTuple,
  parseKnowledgeView,
  parseMemberMetadata,
  parseMemberPath,
  parseMissionScope,
  parsePreparedRef,
  parseResultRef,
  parseRevisionRef,
  parseRootRef,
  parseSha256,
  parseSourceHandle,
  parseStageSealRef,
  parseTitle,
  parseUuid,
  purposeSchema,
} from '../contracts/identity.js';
import { type ArtifactRef } from '../contracts/knowledge.js';
import {
  type Mutation,
  type MutationRequest,
  parseMutationBody,
  parseMutationRequest,
} from '../contracts/workbench.js';
import { captureLibraryValue, LibraryError } from './capture.js';
export { LibraryError } from './capture.js';

const namespaceTextEncoder = new TextEncoder();

function parseNamespaceField(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1) {
    throw new LibraryError('invalid-input');
  }
  if (value.includes('\u0000')) {
    throw new LibraryError('invalid-input');
  }
  if (namespaceTextEncoder.encode(value).length > 256) {
    throw new LibraryError('invalid-input');
  }
  return value;
}

function parseNamespaceEndpoint(value: unknown): string {
  const text = parseNamespaceField(value);
  if (!/^https?:\/\/[^/?#@\s]+:[0-9]{1,5}$/.test(text)) {
    throw new LibraryError('invalid-input');
  }
  let origin: string;
  try {
    origin = new URL(text).origin;
  } catch {
    throw new LibraryError('invalid-input');
  }
  // new URL elides default ports, so a default port is not canonical here.
  if (origin !== text || !/^[\x21-\x7e]+$/.test(text)) {
    throw new LibraryError('invalid-input');
  }
  return text;
}

function parseNamespaceRegion(value: unknown): string {
  const text = parseNamespaceField(value);
  if (text.length > 64 || !/^[a-z0-9][a-z0-9-]*$/.test(text)) {
    throw new LibraryError('invalid-input');
  }
  return text;
}

function parseNamespaceBucket(value: unknown): string {
  const text = parseNamespaceField(value);
  if (
    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(text) ||
    text.includes('..') ||
    /^\d+\.\d+\.\d+\.\d+$/.test(text)
  ) {
    throw new LibraryError('invalid-input');
  }
  return text;
}

const MUTATION_REQUEST_BYTE_CAP = 128 * 1024;

export type Commitment = Readonly<{ canonical: string; digest: Sha256 }>;

function commitTuple(tuple: readonly unknown[]): Commitment {
  const canonical = JSON.stringify(tuple);
  const digest = createHash('sha256').update(canonical).digest('hex') as Sha256;
  return { canonical, digest };
}

function sortByUuidAscii<T>(items: readonly T[], id: (item: T) => string): T[] {
  return [...items].sort((left, right) => {
    const a = id(left);
    const b = id(right);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function tupleR(root: RootRef): [UUID, UUID, Sha256, 'library.root.v1'] {
  return [root.libraryId, root.rootId, root.digest, root.format];
}

function tupleF(ref: Readonly<{ id: UUID; digest: Sha256 }>): [UUID, Sha256] {
  return [ref.id, ref.digest];
}

function tupleV(view: KnowledgeView): [[UUID, UUID, Sha256, 'library.root.v1'], [UUID, Sha256]] {
  return [tupleR(view.storyRoot), tupleF(view.attachments)];
}

function tupleS(scope: MissionScope): [AccountId, UUID, UUID, UUID] {
  return [scope.ownerId, scope.campaignId, scope.operationId, scope.missionId];
}

function tupleRevision(revision: RevisionRef): [string, string, number] {
  return [revision.documentId, revision.revisionId, revision.generation];
}

function tupleScopedDocument(
  scopeId: UUID,
  revision: RevisionRef,
): [UUID, string, string, number] {
  return [scopeId, revision.documentId, revision.revisionId, revision.generation];
}

function tupleM(metadata: MemberMetadata): [string, string, string, string, unknown[]] {
  return [
    metadata.role,
    metadata.authority,
    metadata.visibility,
    metadata.title,
    metadata.provenance.map((entry) => tupleE(entry)),
  ];
}

function tupleE(evidence: EvidenceRef): unknown[] {
  if ('kind' in evidence) {
    return ['reserved-scene.v1', evidence.sceneId];
  }
  return [
    tupleH(evidence.handle),
    evidence.relation,
    evidence.projectionId,
    evidence.offset,
    evidence.length,
    evidence.consultationId,
    evidence.sliceSha256,
  ];
}

function tupleH(handle: SourceHandle): [ReturnType<typeof tupleV>, UUID, UUID] {
  return [tupleV(handle.view), handle.attachmentId, handle.memberVersionId];
}

function tupleA(artifact: ArtifactRef): [UUID, UUID, UUID] {
  return [artifact.stageId, artifact.artifactId, artifact.versionId];
}

function tupleGrants(grants: readonly GrantTuple[]): GrantTuple[] {
  return sortByUuidAscii(grants, (grant) => grant[0]).map((grant) => [...grant] as GrantTuple);
}

function tupleNref(scopeId: UUID, namespaceDigest: Sha256): [UUID, Sha256] {
  return [scopeId, namespaceDigest];
}

function tuplePermission(input: {
  permissionId: UUID;
  epoch: number;
  ownerId: AccountId;
  libraryId: UUID;
  purpose: 'world' | 'rules' | 'story';
}): [UUID, number, AccountId, UUID, string] {
  return [input.permissionId, input.epoch, input.ownerId, input.libraryId, input.purpose];
}

function buildMutationOperationTuple(mutation: Mutation): unknown[] {
  switch (mutation.kind) {
    case 'create-scratch':
      return ['create-scratch', mutation.title, mutation.body];
    case 'revise-scratch':
      return [
        'revise-scratch',
        tupleA(mutation.artifact),
        tupleRevision(mutation.expectedRevision),
        mutation.body,
      ];
    case 'create-candidate':
      return [
        'create-candidate',
        mutation.path,
        mutation.role,
        mutation.title,
        mutation.provenance.map((entry) => tupleE(entry)),
        mutation.body,
      ];
    case 'revise-member':
      return [
        'revise-member',
        tupleH(mutation.source),
        mutation.title,
        mutation.provenance.map((entry) => tupleE(entry)),
        mutation.body,
      ];
    case 'revise-candidate':
      return [
        'revise-candidate',
        tupleA(mutation.artifact),
        tupleRevision(mutation.expectedRevision),
        mutation.title,
        mutation.provenance.map((entry) => tupleE(entry)),
        mutation.body,
      ];
    case 'discard':
      return ['discard', tupleA(mutation.artifact)];
    default: {
      const _exhaustive: never = mutation;
      return _exhaustive;
    }
  }
}

export function mutationCommitment(
  scope: MissionScope,
  stageId: UUID,
  request: MutationRequest,
): Commitment {
  const capturedScope = captureLibraryValue(scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedStageId = captureLibraryValue(stageId, MUTATION_REQUEST_BYTE_CAP);
  const capturedRequest = captureLibraryValue(request, MUTATION_REQUEST_BYTE_CAP);
  const parsedScope = parseMissionScope(capturedScope);
  const parsedStageId = parseUuid(capturedStageId);
  const parsedRequest = parseMutationRequest(capturedRequest);
  const tuple: unknown[] = [
    'library.mutation.v1',
    tupleS(parsedScope),
    parsedStageId,
    parsedRequest.invocationId,
    parsedRequest.expectedFence,
    buildMutationOperationTuple(parsedRequest.mutation),
  ];
  return commitTuple(tuple);
}

export type RootMemberDeltaInput = Readonly<{
  memberId: UUID;
  versionId: UUID;
  path: string;
  scopeId: UUID;
  revision: RevisionRef;
  metadata: MemberMetadata;
  baseVersionId: UUID | null;
}>;

export type RootCommitmentInput = Readonly<{
  libraryId: UUID;
  rootId: UUID;
  ordinal: number;
  parent: RootRef | null;
  kind: 'story' | 'reference-world' | 'reference-rules';
  scopeId: UUID;
  resultingMemberCount: number;
  members: readonly RootMemberDeltaInput[];
}>;

export function commitmentRoot(input: RootCommitmentInput): Commitment {
  const members = sortByUuidAscii(input.members, (member) => member.memberId).map((member) => [
    member.memberId,
    member.versionId,
    parseMemberPath(member.path),
    tupleScopedDocument(parseUuid(member.scopeId), parseRevisionRef(member.revision)),
    tupleM(parseMemberMetadata(member.metadata)),
    member.baseVersionId,
  ]);
  return commitTuple([
    'library.root.v1',
    parseUuid(input.libraryId),
    parseUuid(input.rootId),
    input.ordinal,
    input.parent === null ? null : tupleR(parseRootRef(input.parent)),
    input.kind,
    parseUuid(input.scopeId),
    input.resultingMemberCount,
    members,
  ]);
}

export type AttachmentCommitmentEntry = Readonly<{
  attachmentId: UUID;
  alias: string;
  purpose: 'story' | 'world' | 'rules';
  releaseId: UUID;
  root: RootRef;
}>;

export type AttachmentSetCommitmentInput = Readonly<{
  setId: UUID;
  storyLibraryId: UUID;
  storyAttachmentId: UUID;
  attachments: readonly AttachmentCommitmentEntry[];
}>;

export function commitmentAttachments(input: AttachmentSetCommitmentInput): Commitment {
  const attachments = sortByUuidAscii(input.attachments, (entry) => entry.attachmentId).map(
    (entry) => [
      parseUuid(entry.attachmentId),
      entry.alias,
      entry.purpose,
      parseUuid(entry.releaseId),
      tupleR(parseRootRef(entry.root)),
    ],
  );
  return commitTuple([
    'library.attachments.v1',
    parseUuid(input.setId),
    parseUuid(input.storyLibraryId),
    parseUuid(input.storyAttachmentId),
    attachments,
  ]);
}

export type SelectedArtifactCommitmentInput = Readonly<{
  artifact: ArtifactRef;
  targetPath: string;
  baseVersionId: UUID | null;
  scopeId: UUID;
  revision: RevisionRef;
  metadata: MemberMetadata;
}>;

export type SealCommitmentInput = Readonly<{
  sealId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  stageId: UUID;
  fence: number;
  body: BodyRef;
  capturedGrantTuples: readonly GrantTuple[];
  selected: readonly SelectedArtifactCommitmentInput[];
  evidence: readonly EvidenceRef[];
}>;

export function commitmentSeal(input: SealCommitmentInput): Commitment {
  const selected = sortByUuidAscii(input.selected, (entry) => entry.artifact.artifactId).map(
    (entry) => [
      tupleA(entry.artifact),
      parseMemberPath(entry.targetPath),
      entry.baseVersionId,
      tupleScopedDocument(parseUuid(entry.scopeId), parseRevisionRef(entry.revision)),
      tupleM(parseMemberMetadata(entry.metadata)),
    ],
  );
  const evidence = input.evidence.map((entry) => tupleE(entry));
  return commitTuple([
    'library.seal.v1',
    parseUuid(input.sealId),
    tupleS(parseMissionScope(input.scope)),
    tupleV(parseKnowledgeView(input.view)),
    parseUuid(input.stageId),
    input.fence,
    tupleF(parseBodyRef(input.body)),
    tupleGrants(input.capturedGrantTuples.map((grant) => parseGrantTuple(grant))),
    selected,
    evidence,
  ]);
}

export type PreparationCommitmentInput = Readonly<{
  prepId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  seal: StageSealRef;
  body: BodyRef;
  result: ResultRef;
  capturedGrantTuples: readonly GrantTuple[];
  namespaceDigest: Sha256;
  nextRoot: RootRef;
  passageRevision: Readonly<{ scopeId: UUID; revision: RevisionRef }>;
  passageMemberVersionId: UUID;
  members: readonly RootMemberDeltaInput[];
}>;

export function commitmentPreparation(input: PreparationCommitmentInput): Commitment {
  const members = sortByUuidAscii(input.members, (member) => member.memberId).map((member) => [
    member.memberId,
    member.versionId,
    parseMemberPath(member.path),
    tupleScopedDocument(parseUuid(member.scopeId), parseRevisionRef(member.revision)),
    tupleM(parseMemberMetadata(member.metadata)),
    member.baseVersionId,
  ]);
  return commitTuple([
    'library.prepare.v1',
    parseUuid(input.prepId),
    tupleS(parseMissionScope(input.scope)),
    tupleV(parseKnowledgeView(input.view)),
    tupleF(parseStageSealRef(input.seal)),
    tupleF(parseBodyRef(input.body)),
    tupleF(parseResultRef(input.result)),
    tupleGrants(input.capturedGrantTuples.map((grant) => parseGrantTuple(grant))),
    parseSha256(input.namespaceDigest),
    tupleR(parseRootRef(input.nextRoot)),
    tupleScopedDocument(
      parseUuid(input.passageRevision.scopeId),
      parseRevisionRef(input.passageRevision.revision),
    ),
    parseUuid(input.passageMemberVersionId),
    members,
  ]);
}

export type AdoptionCommitmentInput = Readonly<{
  receiptId: UUID;
  scope: MissionScope;
  prepared: PreparedRef;
  nextRoot: RootRef;
  passageRevision: Readonly<{ scopeId: UUID; revision: RevisionRef }>;
  passageMemberVersionId: UUID;
}>;

export function commitmentAdoption(input: AdoptionCommitmentInput): Commitment {
  return commitTuple([
    'library.adopt.v1',
    parseUuid(input.receiptId),
    tupleS(parseMissionScope(input.scope)),
    tupleF(parsePreparedRef(input.prepared)),
    tupleR(parseRootRef(input.nextRoot)),
    tupleScopedDocument(
      parseUuid(input.passageRevision.scopeId),
      parseRevisionRef(input.passageRevision.revision),
    ),
    parseUuid(input.passageMemberVersionId),
  ]);
}

export type OpeningCommitmentInput = Readonly<{
  ownerId: AccountId;
  clientKey: ClientKey;
  campaignId: UUID;
  operationId: UUID;
  missionId: UUID;
  sceneId: UUID;
  requestDigest: Sha256;
  namespaceDigest: Sha256;
  genesisRoot: RootRef;
  attachmentSet: AttachmentSetRef;
  capturedGrantTuples: readonly GrantTuple[];
}>;

export function commitmentOpening(input: OpeningCommitmentInput): Commitment {
  return commitTuple([
    'library.opening.v1',
    parseAccountId(input.ownerId),
    parseClientKey(input.clientKey),
    parseUuid(input.campaignId),
    parseUuid(input.operationId),
    parseUuid(input.missionId),
    parseUuid(input.sceneId),
    parseSha256(input.requestDigest),
    parseSha256(input.namespaceDigest),
    tupleR(parseRootRef(input.genesisRoot)),
    tupleF(input.attachmentSet),
    tupleGrants(input.capturedGrantTuples.map((grant) => parseGrantTuple(grant))),
  ]);
}

export function commitmentReferencePrepare(input: {
  intentId: UUID;
  authorId: AccountId;
  libraryId: UUID;
  scopeId: UUID;
  purpose: 'world' | 'rules';
  requestDigest: Sha256;
  namespaceDigest: Sha256;
  parent: RootRef | null;
  nextRoot: RootRef;
  releaseId: UUID;
  label: string;
  members: readonly RootMemberDeltaInput[];
}): Commitment {
  const members = sortByUuidAscii(input.members, (member) => member.memberId).map((member) => [
    member.memberId,
    member.versionId,
    parseMemberPath(member.path),
    tupleScopedDocument(parseUuid(member.scopeId), parseRevisionRef(member.revision)),
    tupleM(parseMemberMetadata(member.metadata)),
    member.baseVersionId,
  ]);
  return commitTuple([
    'library.reference-prepare.v1',
    parseUuid(input.intentId),
    parseAccountId(input.authorId),
    parseUuid(input.libraryId),
    parseUuid(input.scopeId),
    purposeSchema.parse(input.purpose),
    parseSha256(input.requestDigest),
    parseSha256(input.namespaceDigest),
    input.parent === null ? null : tupleR(parseRootRef(input.parent)),
    tupleR(parseRootRef(input.nextRoot)),
    parseUuid(input.releaseId),
    parseTitle(input.label),
    members,
  ]);
}

export type GenesisEntryInput = Readonly<{
  slotId: UUID;
  versionId: UUID;
  documentId: UUID;
  path: string;
  metadata: MemberMetadata;
  body: string;
}>;

export type OpeningAttachmentInput = Readonly<{
  attachmentId: UUID;
  alias: string;
  purpose: 'world' | 'rules';
  releaseId: UUID;
  root: RootRef;
  label: string;
  releaseEpoch: number;
  grantId: UUID;
  issuer: Readonly<{
    permissionId: UUID;
    epoch: number;
    ownerId: AccountId;
    libraryId: UUID;
    purpose: 'world' | 'rules';
    releaseId: UUID;
  }>;
}>;

export type OriginalOpeningInput = Readonly<{
  intentId: UUID;
  ownerId: AccountId;
  clientKey: ClientKey;
  budgetId: UUID;
  scope: MissionScope;
  sceneId: UUID;
  libraryId: UUID;
  namespace: Readonly<{ scopeId: UUID; namespaceDigest: Sha256 }>;
  genesisRootId: UUID;
  attachmentSetId: UUID;
  storyAttachmentId: UUID;
  entries: readonly GenesisEntryInput[];
  attachments: readonly OpeningAttachmentInput[];
}>;

export function originalOpening(input: OriginalOpeningInput): Commitment {
  const attachments = sortByUuidAscii(input.attachments, (entry) => entry.attachmentId).map(
    (entry) => [
      parseUuid(entry.attachmentId),
      entry.alias,
      purposeSchema.parse(entry.purpose),
      parseUuid(entry.releaseId),
      tupleR(parseRootRef(entry.root)),
      parseTitle(entry.label),
      entry.releaseEpoch,
      parseUuid(entry.grantId),
      1,
      [
        parseUuid(entry.issuer.permissionId),
        entry.issuer.epoch,
        parseAccountId(entry.issuer.ownerId),
        parseUuid(entry.issuer.libraryId),
        purposeSchema.parse(entry.issuer.purpose),
        parseUuid(entry.issuer.releaseId),
      ],
    ],
  );
  const entries = input.entries.map((entry) => [
    parseUuid(entry.slotId),
    parseUuid(entry.versionId),
    parseUuid(entry.documentId),
    parseMemberPath(entry.path),
    tupleM(parseMemberMetadata(entry.metadata)),
    parseMutationBody(entry.body),
  ]);
  return commitTuple([
    'library.opening-intent.v1',
    parseUuid(input.intentId),
    parseAccountId(input.ownerId),
    parseClientKey(input.clientKey),
    parseUuid(input.budgetId),
    tupleS(parseMissionScope(input.scope)),
    parseUuid(input.sceneId),
    parseUuid(input.libraryId),
    tupleNref(parseUuid(input.namespace.scopeId), parseSha256(input.namespace.namespaceDigest)),
    parseUuid(input.genesisRootId),
    parseUuid(input.attachmentSetId),
    parseUuid(input.storyAttachmentId),
    entries,
    attachments,
  ]);
}

export type ReleaseEntryInput = GenesisEntryInput &
  Readonly<{
    base: Readonly<{ versionId: UUID; revision: RevisionRef }> | null;
  }>;

export type OriginalReferenceInput = Readonly<{
  intentId: UUID;
  authorId: AccountId;
  clientKey: ClientKey;
  budgetId: UUID;
  libraryId: UUID;
  namespace: Readonly<{ scopeId: UUID; namespaceDigest: Sha256 }>;
  purpose: 'world' | 'rules';
  parent: RootRef | null;
  rootId: UUID;
  releaseId: UUID;
  label: string;
  permission: Readonly<{
    permissionId: UUID;
    epoch: number;
    ownerId: AccountId;
    libraryId: UUID;
    purpose: 'world' | 'rules';
  }>;
  entries: readonly ReleaseEntryInput[];
}>;

export function originalReference(input: OriginalReferenceInput): Commitment {
  const entries = input.entries.map((entry) => [
    parseUuid(entry.slotId),
    parseUuid(entry.versionId),
    parseUuid(entry.documentId),
    parseMemberPath(entry.path),
    tupleM(parseMemberMetadata(entry.metadata)),
    parseMutationBody(entry.body),
    entry.base === null
      ? null
      : [parseUuid(entry.base.versionId), tupleRevision(parseRevisionRef(entry.base.revision))],
  ]);
  return commitTuple([
    'library.reference-intent.v1',
    parseUuid(input.intentId),
    parseAccountId(input.authorId),
    parseClientKey(input.clientKey),
    parseUuid(input.budgetId),
    parseUuid(input.libraryId),
    tupleNref(parseUuid(input.namespace.scopeId), parseSha256(input.namespace.namespaceDigest)),
    purposeSchema.parse(input.purpose),
    input.parent === null ? null : tupleR(parseRootRef(input.parent)),
    parseUuid(input.rootId),
    parseUuid(input.releaseId),
    parseTitle(input.label),
  tuplePermission({
    ...input.permission,
    purpose: purposeSchema.parse(input.permission.purpose),
  }),
    entries,
  ]);
}

export type OriginalContinuationInput = Readonly<{
  intentId: UUID;
  clientKey: ClientKey;
  budgetId: UUID;
  scope: MissionScope;
  sceneId: UUID;
  libraryId: UUID;
  namespace: Readonly<{ scopeId: UUID; namespaceDigest: Sha256 }>;
  view: KnowledgeView;
  grants: readonly GrantTuple[];
}>;

export function originalContinuation(input: OriginalContinuationInput): Commitment {
  return commitTuple([
    'library.continuation-intent.v1',
    parseUuid(input.intentId),
    parseClientKey(input.clientKey),
    parseUuid(input.budgetId),
    tupleS(parseMissionScope(input.scope)),
    parseUuid(input.sceneId),
    parseUuid(input.libraryId),
    tupleNref(parseUuid(input.namespace.scopeId), parseSha256(input.namespace.namespaceDigest)),
    tupleV(parseKnowledgeView(input.view)),
    tupleGrants(input.grants.map((grant) => parseGrantTuple(grant))),
  ]);
}

export type OperationReservationInput = Readonly<{
  budgetId: UUID;
  scope: MissionScope;
  sceneId: UUID;
  libraryId: UUID;
  namespace: Readonly<{ scopeId: UUID; namespaceDigest: Sha256 }>;
  intentId: UUID;
  clientKey: ClientKey;
  requestDigest: Sha256;
  base:
    | Readonly<{
        kind: 'opening';
        genesisRootId: UUID;
        attachmentSetId: UUID;
        storyAttachmentId: UUID;
        grants: readonly GrantTuple[];
      }>
    | Readonly<{
        kind: 'continuation';
        view: KnowledgeView;
        grants: readonly GrantTuple[];
      }>;
}>;

export function originalOperationReservation(input: OperationReservationInput): Commitment {
  const baseTuple =
    input.base.kind === 'opening'
      ? ([
          'opening',
          parseUuid(input.base.genesisRootId),
          parseUuid(input.base.attachmentSetId),
          parseUuid(input.base.storyAttachmentId),
          tupleGrants(input.base.grants.map((grant) => parseGrantTuple(grant))),
        ] as const)
      : ([
          'continuation',
          tupleV(parseKnowledgeView(input.base.view)),
          tupleGrants(input.base.grants.map((grant) => parseGrantTuple(grant))),
        ] as const);
  return commitTuple([
    'library.operation-reservation.v1',
    parseUuid(input.budgetId),
    tupleS(parseMissionScope(input.scope)),
    parseUuid(input.sceneId),
    parseUuid(input.libraryId),
    tupleNref(parseUuid(input.namespace.scopeId), parseSha256(input.namespace.namespaceDigest)),
    parseUuid(input.intentId),
    parseClientKey(input.clientKey),
    parseSha256(input.requestDigest),
    baseTuple,
  ]);
}

export type BudgetChargeInput = Readonly<{
  budgetId: UUID;
  kind: 'opening' | 'reference' | 'operation';
  logicalKey: UUID;
  authorityTuple: unknown[];
  units: number;
  chargedBytes: string;
}>;

export function budgetCharge(input: BudgetChargeInput): Commitment {
  return commitTuple([
    'library.charge.v1',
    parseUuid(input.budgetId),
    input.kind,
    parseUuid(input.logicalKey),
    input.authorityTuple,
    input.units,
    input.chargedBytes,
  ]);
}

export type PassageRequestInput = Readonly<{
  prepId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  result: ResultRef;
  body: BodyRef;
  seal: StageSealRef;
  namespace: Readonly<{ scopeId: UUID; namespaceDigest: Sha256 }>;
  sceneId: UUID;
  title: string;
  paragraphs: readonly string[];
  reservedRootId: UUID;
  passageSlotId: UUID;
  passageVersionId: UUID;
  selected: readonly SelectedArtifactCommitmentInput[];
}>;

export function passageRequest(input: PassageRequestInput): Commitment {
  const selected = sortByUuidAscii(input.selected, (entry) => entry.artifact.artifactId).map(
    (entry) => [
      tupleA(entry.artifact),
      parseMemberPath(entry.targetPath),
      entry.baseVersionId,
      tupleScopedDocument(parseUuid(entry.scopeId), parseRevisionRef(entry.revision)),
      tupleM(parseMemberMetadata(entry.metadata)),
    ],
  );
  const paragraphs = input.paragraphs.map((paragraph) => parseMutationBody(paragraph));
  return commitTuple([
    'library.passage-request.v1',
    parseUuid(input.prepId),
    tupleS(parseMissionScope(input.scope)),
    tupleV(parseKnowledgeView(input.view)),
    tupleF(parseResultRef(input.result)),
    tupleF(parseBodyRef(input.body)),
    tupleF(parseStageSealRef(input.seal)),
    tupleNref(parseUuid(input.namespace.scopeId), parseSha256(input.namespace.namespaceDigest)),
    parseUuid(input.sceneId),
    parseTitle(input.title),
    paragraphs,
    parseUuid(input.reservedRootId),
    parseUuid(input.passageSlotId),
    parseUuid(input.passageVersionId),
    selected,
  ]);
}

export type NamespaceCommitmentInput = Readonly<{
  deploymentId: UUID;
  endpoint: string;
  region: string;
  bucket: string;
}>;

export function commitmentNamespace(input: NamespaceCommitmentInput): Commitment {
  return commitTuple([
    'library.namespace.v1',
    parseUuid(input.deploymentId),
    parseNamespaceEndpoint(input.endpoint),
    parseNamespaceRegion(input.region),
    parseNamespaceBucket(input.bucket),
    true,
    '',
  ]);
}