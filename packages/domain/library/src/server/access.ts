import type {
  AccountId,
  AdoptionRef,
  BodyRef,
  ClientKey,
  EvidenceRef,
  GrantTuple,
  InvocationId,
  KnowledgeView,
  MemberMetadata,
  MissionScope,
  PreparedRef,
  Purpose,
  ResultRef,
  RevisionRef,
  RootRef,
  ScopedRevision,
  Sha256,
  SourceHandle,
  StageSealRef,
  UUID,
} from '../contracts/index.js';
import type { ArtifactRef, ConsultationRecord } from '../contracts/knowledge.js';
import type { Transaction } from '@offscreen/db';

export type OwnedCampaignRef = Readonly<{
  ownerId: AccountId;
  campaignId: UUID;
}>;

export type Permission = Readonly<{
  permissionId: UUID;
  epoch: number;
  ownerId: AccountId;
  libraryId: UUID;
  purpose: Purpose;
}>;

export type Issuer = Permission & Readonly<{ releaseId: UUID }>;

export type NamespaceRef = Readonly<{
  storageScopeId: UUID;
  namespaceDigest: Sha256;
}>;

export type InvocationBinding = Readonly<{
  scope: MissionScope;
  invocationId: InvocationId;
  stageId: UUID;
  expectedFence: number;
  requestDigest: Sha256;
}>;

export type OperationReservation = Readonly<{
  budgetId: UUID;
  scope: MissionScope;
  sceneId: UUID;
  libraryId: UUID;
  namespace: NamespaceRef;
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

export type GenesisEntry = Readonly<{
  slotId: UUID;
  versionId: UUID;
  documentId: UUID;
  path: string;
  metadata: MemberMetadata;
  body: string;
}>;

export type ReleaseEntry = GenesisEntry &
  Readonly<{
    base: Readonly<{ versionId: UUID; revision: RevisionRef }> | null;
  }>;

export type OpeningAttachment = Readonly<{
  attachmentId: UUID;
  alias: string;
  purpose: Purpose;
  releaseId: UUID;
  root: RootRef;
  label: string;
  releaseEpoch: number;
  grantId: UUID;
  grantEpoch: 1;
  issuer: Issuer;
}>;

export type OpeningBinding = Readonly<{
  intentId: UUID;
  ownerId: AccountId;
  clientKey: ClientKey;
  requestDigest: Sha256;
  requestCanonical: string;
  reservation: OperationReservation & {
    base: Extract<OperationReservation['base'], { kind: 'opening' }>;
  };
  entries: readonly GenesisEntry[];
  attachments: readonly OpeningAttachment[];
}>;

export type ReferenceBinding = Readonly<{
  intentId: UUID;
  authorId: AccountId;
  clientKey: ClientKey;
  budgetId: UUID;
  libraryId: UUID;
  namespace: NamespaceRef;
  purpose: Purpose;
  predecessor: RootRef | null;
  rootId: UUID;
  releaseId: UUID;
  label: string;
  requestDigest: Sha256;
  requestCanonical: string;
  permission: Permission;
  entries: readonly ReleaseEntry[];
}>;

export type EligibleBinding = Readonly<{
  reservation: OperationReservation;
  view: KnowledgeView;
  grants: readonly GrantTuple[];
  phase: 'admitting' | 'running' | 'result-ready';
  activeOperationId: UUID;
  creativePermission: 'descriptive' | 'none';
  invocation: InvocationBinding | null;
  result: ResultRef | null;
}>;

export type TrustedReadScope =
  | Readonly<{ kind: 'mission'; scope: MissionScope; view: KnowledgeView }>
  | Readonly<{
      kind: 'history';
      campaign: OwnedCampaignRef;
      sceneId: UUID;
      view: KnowledgeView;
    }>;

export type ReadBinding =
  | Readonly<{
      kind: 'mission';
      scope: MissionScope;
      view: KnowledgeView;
      grants: readonly GrantTuple[];
      phase: 'running';
      activeOperationId: UUID;
      ownerId: AccountId;
    }>
  | Readonly<{
      kind: 'history';
      campaign: OwnedCampaignRef;
      sceneId: UUID;
      operationId: UUID;
      view: KnowledgeView;
      passageHandle: SourceHandle;
      passage: ScopedRevision;
      adoption: AdoptionRef;
    }>;

export type CustodyBinding = Readonly<{
  scope: MissionScope;
  reservation: OperationReservation;
  view: KnowledgeView;
  phase: 'admitting' | 'running' | 'result-ready' | 'published' | 'terminated';
  ownerId: AccountId;
}>;

export type ReleaseControlBinding = Readonly<{
  ownerId: AccountId;
  libraryId: UUID;
  releaseId: UUID;
  purpose: Purpose;
  permission: Permission;
}>;

export type AttachmentControlBinding = Readonly<{
  campaign: OwnedCampaignRef;
  view: KnowledgeView;
  setId: UUID;
  attachmentId: UUID;
  releaseId: UUID;
  activeOperationId: UUID | null;
}>;

export type ValidatedBodyBinding = Readonly<{
  body: BodyRef;
  scope: MissionScope;
  view: KnowledgeView;
  stageId: UUID;
  fence: number;
  selected: readonly ArtifactRef[];
  evidence: readonly EvidenceRef[];
  consultations: readonly ConsultationRecord[];
  sceneId: UUID;
  title: string;
  paragraphs: readonly string[];
}>;

export type ValidatedResultBinding = Readonly<{
  result: ResultRef;
  body: BodyRef;
  seal: StageSealRef;
  scope: MissionScope;
  view: KnowledgeView;
  sceneId: UUID;
  outcome: 'fixture-success';
}>;

export type HistoricalAdoptionBinding = Readonly<{
  scope: MissionScope;
  result: ResultRef;
  prepared: PreparedRef;
  sceneId: UUID;
  view: KnowledgeView;
  passage: ScopedRevision;
  passageHandle: SourceHandle;
  receipt: AdoptionRef;
}>;

export type ExecutorContext = Readonly<{
  executorId: string;
  deadlineEpochMs: number;
  stoppedExecutors: readonly Readonly<{
    executorId: string;
    exitReceiptId: UUID;
  }>[];
}>;

export type NamespaceConfig = Readonly<{
  scopeId: UUID;
  deploymentId: UUID;
  endpoint: string;
  region: string;
  bucket: string;
  credentials: Readonly<{
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
  }>;
}>;

export type LockEligibleInput = Readonly<
  { scope: MissionScope; expectedView: KnowledgeView } & (
    | {
        action: 'reserve' | 'dispatch' | 'settle';
        invocationId: InvocationId;
      }
    | {
        action: 'admit-capacity' | 'seal' | 'prepare' | 'adopt';
        invocationId?: never;
      }
  )
>;

export interface AuthorityPort {
  lockOpening(tx: Transaction, intentId: UUID): Promise<OpeningBinding>;
  lockReference(tx: Transaction, intentId: UUID): Promise<ReferenceBinding>;
  lockEligible(
    tx: Transaction,
    input: LockEligibleInput,
  ): Promise<EligibleBinding>;
  checkRead(tx: Transaction, input: TrustedReadScope): Promise<ReadBinding>;
  lockCustody(tx: Transaction, scope: MissionScope): Promise<CustodyBinding>;
  checkConsultations(
    tx: Transaction,
    scope: MissionScope,
    ids: readonly UUID[],
  ): Promise<readonly ConsultationRecord[]>;
  lockReleaseControl(
    tx: Transaction,
    releaseId: UUID,
  ): Promise<ReleaseControlBinding>;
  lockAttachmentControl(
    tx: Transaction,
    ownedCampaign: OwnedCampaignRef,
    setId: UUID,
    attachmentId: UUID,
  ): Promise<AttachmentControlBinding>;
  checkBody(
    tx: Transaction,
    scope: MissionScope,
    body: BodyRef,
  ): Promise<ValidatedBodyBinding>;
  checkResult(
    tx: Transaction,
    scope: MissionScope,
    result: ResultRef,
  ): Promise<ValidatedResultBinding>;
  checkHistoricalAdoption(
    tx: Transaction,
    input: Readonly<{
      scope: MissionScope;
      result: ResultRef;
      prepared: PreparedRef;
    }>,
  ): Promise<HistoricalAdoptionBinding>;
}