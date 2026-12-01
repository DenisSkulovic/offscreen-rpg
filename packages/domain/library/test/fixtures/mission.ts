import { createHash } from 'node:crypto';
import { TextEncoder } from 'node:util';
import { sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type {
  AccountId,
  ArtifactRef,
  BodyRef,
  ConsultationRecord,
  EvidenceRef,
  InvocationId,
  KnowledgeView,
  MemberMetadata,
  MissionScope,
  MutationRequest,
  ReadResult,
  ProjectionId,
  ResultRef,
  Sha256,
  SourceHandle,
  StageSealRef,
  StageSnapshot,
  UUID,
} from '@offscreen/library/contracts';
import {
  parseArtifactRef,
  parseBodyRef,
  parseEvidenceRef,
  parseAccountId,
  parseKnowledgeView,
  parseMissionScope,
  parseMutationBody,
  parseSha256,
  parseResultRef,
  parseSourceHandle,
  parseStageSealRef,
  parseTitle,
  parseUuid,
} from '@offscreen/library/contracts';
import type { InvocationBinding, ValidatedBodyBinding, ValidatedResultBinding } from '@offscreen/library/server';
import { LibraryError, mutationCommitment } from '@offscreen/library/server';
import {
  FIXTURE_MAX_CONSULTATIONS_PER_OPERATION,
  FIXTURE_MAX_INVOCATIONS_PER_OPERATION,
} from './schema.js';
import {
  assertFixtureConsultationCapacity,
  assertFixtureInvocationCapacity,
  loadFixtureCampaignForShare,
  loadFixtureOperationForUpdate,
  lockFixtureAllocationGate,
  lockFixtureOwnerForShare,
  assertFixtureUpdateFits,
} from './admission.js';
import { assertFixtureRowFits } from './row-accounting.js';
import { readRetainedStage } from './lifecycle.js';
import {
  assertConsultationRowExact,
  assertInvocationAgainstStage,
  assertInvocationRecordExact,
  assertPhaseTransition,
  assertPositiveLogicalPosition,
  assertResultSealEvidence,
  assertRetainedStageForScope,
  consultationFromReadOutput,
  type ConsultationRowFields,
  type InvocationRecord,
  type RetainedStage,
} from './lifecycle-checks.js';

const textEncoder = new TextEncoder();

export const FIXTURE_BODY_COMMITMENT_BYTE_CAP = 256 * 1024;
export const FIXTURE_RESULT_COMMITMENT_BYTE_CAP = 16 * 1024;

/** PROOF §3.1 fixture-body golden (planner literal; digest not derived from encoder). */
export const PROOF_FIXTURE_BODY_CANONICAL = String.raw`["library.fixture.body.v1","00000000-0000-4000-8000-000000000014",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],"00000000-0000-4000-8000-000000000011",1,[["00000000-0000-4000-8000-000000000011","00000000-0000-4000-8000-000000000012","00000000-0000-4000-8000-000000000013"]],[[[[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],"00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000c"],"supports","markdown.v1",0,1,"00000000-0000-4000-8000-00000000000d","0000000000000000000000000000000000000000000000000000000000000003"]],"00000000-0000-4000-8000-000000000018","Scene",["a\u0000b"]]`;

export const PROOF_FIXTURE_BODY_DIGEST =
  '3c54487a0c19318c7308d9277d57da7bd45e47656dfa95b3a0a1493d68a9b55b' as Sha256;

/** PROOF §3.1 fixture-result golden (planner literal; digest not derived from encoder). */
export const PROOF_FIXTURE_RESULT_CANONICAL = String.raw`["library.fixture.result.v1","00000000-0000-4000-8000-000000000016",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],["00000000-0000-4000-8000-000000000014","0000000000000000000000000000000000000000000000000000000000000005"],["00000000-0000-4000-8000-000000000015","0000000000000000000000000000000000000000000000000000000000000006"],"00000000-0000-4000-8000-000000000018","fixture-success"]`;

export const PROOF_FIXTURE_RESULT_DIGEST =
  '34241a2b8b3fc361c4e1fe3faec8df93051a5d5b85e36c0e953708056c4fdc3d' as Sha256;

type SqlRow = Record<string, unknown>;
type Commitment = Readonly<{ canonical: string; digest: Sha256 }>;

function fail(code: 'not-found' | 'conflict' | 'not-eligible' | 'limit-exceeded' | 'corrupt'): never {
  throw new LibraryError(code);
}

function commitTuple(tuple: readonly unknown[], byteCap: number): Commitment {
  const canonical = JSON.stringify(tuple);
  if (textEncoder.encode(canonical).length > byteCap) {
    fail('limit-exceeded');
  }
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

function tupleR(root: { libraryId: UUID; rootId: UUID; digest: Sha256; format: 'library.root.v1' }): [
  UUID,
  UUID,
  Sha256,
  'library.root.v1',
] {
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

function tupleA(artifact: ArtifactRef): [UUID, UUID, UUID] {
  return [artifact.stageId, artifact.artifactId, artifact.versionId];
}

function tupleH(handle: SourceHandle): [ReturnType<typeof tupleV>, UUID, UUID] {
  return [tupleV(handle.view), handle.attachmentId, handle.memberVersionId];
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

async function queryOne(tx: Transaction, statement: ReturnType<typeof sql>): Promise<SqlRow | null> {
  const result = await tx.execute(statement as never);
  const rows = result.rows as SqlRow[];
  return rows[0] ?? null;
}

async function exec(tx: Transaction, statement: ReturnType<typeof sql>): Promise<void> {
  await tx.execute(statement as never);
}

function assertScopeOnOperation(
  scope: MissionScope,
  operation: { ownerId: AccountId; campaignId: UUID; id: UUID },
): void {
  if (
    operation.ownerId !== scope.ownerId ||
    operation.campaignId !== scope.campaignId ||
    operation.id !== scope.operationId
  ) {
    fail('not-found');
  }
}

export type FixtureBodyCommitmentInput = Readonly<{
  bodyId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  stageId: UUID;
  fence: number;
  selected: readonly ArtifactRef[];
  evidence: readonly EvidenceRef[];
  sceneId: UUID;
  title: string;
  paragraphs: readonly string[];
}>;

export function commitmentFixtureBody(input: FixtureBodyCommitmentInput): Commitment {
  const selected = sortByUuidAscii(input.selected, (artifact) => artifact.artifactId).map((artifact) =>
    tupleA(artifact),
  );
  const evidence = input.evidence.map((entry) => tupleE(entry));
  const paragraphs = input.paragraphs.map((paragraph) => parseMutationBody(paragraph));
  return commitTuple(
    [
      'library.fixture.body.v1',
      parseUuid(input.bodyId),
      tupleS(parseMissionScope(input.scope)),
      tupleV(parseKnowledgeView(input.view)),
      parseUuid(input.stageId),
      input.fence,
      selected,
      evidence,
      parseUuid(input.sceneId),
      parseTitle(input.title),
      paragraphs,
    ],
    FIXTURE_BODY_COMMITMENT_BYTE_CAP,
  );
}

export type FixtureResultCommitmentInput = Readonly<{
  resultId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  body: BodyRef;
  seal: StageSealRef;
  sceneId: UUID;
}>;

export function commitmentFixtureResult(input: FixtureResultCommitmentInput): Commitment {
  return commitTuple(
    [
      'library.fixture.result.v1',
      parseUuid(input.resultId),
      tupleS(parseMissionScope(input.scope)),
      tupleV(parseKnowledgeView(input.view)),
      tupleF(parseBodyRef(input.body)),
      tupleF(parseStageSealRef(input.seal)),
      parseUuid(input.sceneId),
      'fixture-success',
    ],
    FIXTURE_RESULT_COMMITMENT_BYTE_CAP,
  );
}

function proofGoldenBodyInput(): FixtureBodyCommitmentInput {
  const view = parseKnowledgeView({
    storyRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000007',
      digest: '0000000000000000000000000000000000000000000000000000000000000001',
      format: 'library.root.v1',
    },
    attachments: {
      id: '00000000-0000-4000-8000-000000000008',
      digest: '0000000000000000000000000000000000000000000000000000000000000002',
    },
  });
  const evidence = parseEvidenceRef({
    handle: {
      view,
      attachmentId: '00000000-0000-4000-8000-000000000009',
      memberVersionId: '00000000-0000-4000-8000-00000000000c',
    },
    relation: 'supports',
    projectionId: 'markdown.v1',
    offset: 0,
    length: 1,
    consultationId: '00000000-0000-4000-8000-00000000000d',
    sliceSha256: '0000000000000000000000000000000000000000000000000000000000000003',
  });
  return {
    bodyId: parseUuid('00000000-0000-4000-8000-000000000014'),
    scope: parseMissionScope({
      ownerId: 'owner',
      campaignId: '00000000-0000-4000-8000-000000000001',
      operationId: '00000000-0000-4000-8000-000000000002',
      missionId: '00000000-0000-4000-8000-000000000003',
    }),
    view,
    stageId: parseUuid('00000000-0000-4000-8000-000000000011'),
    fence: 1,
    selected: [
      parseArtifactRef({
        stageId: '00000000-0000-4000-8000-000000000011',
        artifactId: '00000000-0000-4000-8000-000000000012',
        versionId: '00000000-0000-4000-8000-000000000013',
      }),
    ],
    evidence: [evidence],
    sceneId: parseUuid('00000000-0000-4000-8000-000000000018'),
    title: 'Scene',
    paragraphs: ['a\u0000b'],
  };
}

function proofGoldenResultInput(): FixtureResultCommitmentInput {
  const view = parseKnowledgeView({
    storyRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000007',
      digest: '0000000000000000000000000000000000000000000000000000000000000001',
      format: 'library.root.v1',
    },
    attachments: {
      id: '00000000-0000-4000-8000-000000000008',
      digest: '0000000000000000000000000000000000000000000000000000000000000002',
    },
  });
  return {
    resultId: parseUuid('00000000-0000-4000-8000-000000000016'),
    scope: parseMissionScope({
      ownerId: 'owner',
      campaignId: '00000000-0000-4000-8000-000000000001',
      operationId: '00000000-0000-4000-8000-000000000002',
      missionId: '00000000-0000-4000-8000-000000000003',
    }),
    view,
    body: parseBodyRef({
      id: '00000000-0000-4000-8000-000000000014',
      digest: '0000000000000000000000000000000000000000000000000000000000000005',
    }),
    seal: parseStageSealRef({
      id: '00000000-0000-4000-8000-000000000015',
      digest: '0000000000000000000000000000000000000000000000000000000000000006',
    }),
    sceneId: parseUuid('00000000-0000-4000-8000-000000000018'),
  };
}

export function assertFixtureGoldenVectors(): void {
  for (const [label, canonical, expectedDigest, encoded] of [
    [
      'fixture-body',
      PROOF_FIXTURE_BODY_CANONICAL,
      PROOF_FIXTURE_BODY_DIGEST,
      commitmentFixtureBody(proofGoldenBodyInput()).canonical,
    ],
    [
      'fixture-result',
      PROOF_FIXTURE_RESULT_CANONICAL,
      PROOF_FIXTURE_RESULT_DIGEST,
      commitmentFixtureResult(proofGoldenResultInput()).canonical,
    ],
  ] as const) {
    const digest = createHash('sha256').update(canonical).digest('hex');
    if (digest !== expectedDigest) {
      throw new Error(`${label}: literal canonical digest mismatch`);
    }
    if (encoded !== canonical) {
      throw new Error(`${label}: encoder canonical mismatch`);
    }
  }
}

/** Ordered locks for mission writes: allocation gate, owner (share), campaign (share), operation (update). */
async function lockRunningOperation(
  tx: Transaction,
  scope: MissionScope,
): Promise<Awaited<ReturnType<typeof loadFixtureOperationForUpdate>>> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, scope.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const campaign = await loadFixtureCampaignForShare(tx, scope.campaignId, scope.ownerId);
  const operation = await loadFixtureOperationForUpdate(tx, scope.operationId);
  assertScopeOnOperation(scope, operation);
  if (operation.reservedMissionId !== scope.missionId) {
    fail('not-found');
  }
  if (campaign.activeOperationId !== operation.id) {
    fail('not-eligible');
  }
  return operation;
}

async function retainedStageFor(tx: Transaction, scope: MissionScope): Promise<RetainedStage> {
  return assertRetainedStageForScope(await readRetainedStage(tx, scope.operationId), scope);
}

export type IssueFixtureInvocationInput = Readonly<{
  scope: MissionScope;
  invocationId: InvocationId;
  logicalPosition: number;
  request: MutationRequest;
}>;

/**
 * Issue (or replay) an invocation. Requires a running operation and the real retained stage;
 * stage ID and fence come from that stage, never from the caller. Runs in its own transaction
 * AFTER the admission transaction committed.
 */
export async function issueFixtureInvocation(
  tx: Transaction,
  input: IssueFixtureInvocationInput,
): Promise<InvocationBinding> {
  assertPositiveLogicalPosition(input.logicalPosition);
  const operation = await lockRunningOperation(tx, input.scope);
  if (operation.phase !== 'running') {
    fail('not-eligible');
  }
  const stage = await retainedStageFor(tx, input.scope);
  assertInvocationAgainstStage(stage, input.invocationId, input.request);
  const commitment = mutationCommitment(input.scope, stage.id as UUID, input.request);
  const expected: InvocationRecord = {
    missionId: input.scope.missionId,
    logicalPosition: input.logicalPosition,
    stageId: stage.id,
    expectedFence: stage.fence,
    mutationDigest: commitment.digest,
    scopeCanonical: JSON.stringify(input.scope),
  };
  const binding: InvocationBinding = {
    scope: input.scope,
    invocationId: input.invocationId,
    stageId: stage.id as UUID,
    expectedFence: stage.fence,
    requestDigest: commitment.digest,
  };
  const existing = await queryOne(
    tx,
    sql`SELECT mission_id, logical_position, stage_id, expected_fence, mutation_digest, scope_canonical
        FROM fixture_invocation
        WHERE operation_id = ${input.scope.operationId} AND invocation_id = ${input.invocationId}
        FOR UPDATE`,
  );
  if (existing !== null) {
    assertInvocationRecordExact(
      {
        missionId: String(existing.mission_id),
        logicalPosition: Number(existing.logical_position),
        stageId: String(existing.stage_id),
        expectedFence: Number(existing.expected_fence),
        mutationDigest: String(existing.mutation_digest),
        scopeCanonical: String(existing.scope_canonical),
      },
      expected,
    );
    return binding;
  }
  await assertFixtureInvocationCapacity(tx, input.scope.operationId);
  assertFixtureRowFits('fixture_invocation', {
    operationId: input.scope.operationId, invocationId: input.invocationId, missionId: expected.missionId,
    logicalPosition: expected.logicalPosition, stageId: expected.stageId, expectedFence: expected.expectedFence,
    mutationDigest: expected.mutationDigest, scopeCanonical: expected.scopeCanonical,
  });
  await exec(tx, sql`
    INSERT INTO fixture_invocation (
      operation_id, invocation_id, mission_id, logical_position,
      stage_id, expected_fence, mutation_digest, scope_canonical
    ) VALUES (
      ${input.scope.operationId}, ${input.invocationId}, ${expected.missionId}, ${expected.logicalPosition},
      ${expected.stageId}, ${expected.expectedFence}, ${expected.mutationDigest}, ${expected.scopeCanonical}
    )
  `);
  return binding;
}

export type RecordFixtureConsultationInput = Readonly<{
  scope: MissionScope;
  consultationId: UUID;
  /** Actual public read output (service mission read); the record is derived, never supplied. */
  read: ReadResult;
}>;

export async function recordFixtureConsultation(
  tx: Transaction,
  input: RecordFixtureConsultationInput,
): Promise<ConsultationRecord> {
  const operation = await lockRunningOperation(tx, input.scope);
  if (operation.phase !== 'running') {
    fail('not-eligible');
  }
  const record = consultationFromReadOutput(input.scope, input.consultationId, input.read);
  const fields: ConsultationRowFields = {
    scopeCanonical: JSON.stringify(record.scope),
    handleCanonical: JSON.stringify(record.handle),
    projectionId: record.projectionId,
    offset: record.offset,
    actualLength: record.actualLength,
    sliceSha256: record.sliceSha256,
    grantsCanonical: JSON.stringify(record.capturedGrantTuples),
  };
  const existing = await queryOne(
    tx,
    sql`SELECT scope_canonical, handle_canonical, projection_id, byte_offset, actual_length,
               slice_sha256, grants_canonical
        FROM fixture_consultation
        WHERE operation_id = ${input.scope.operationId} AND consultation_id = ${record.consultationId}
        FOR UPDATE`,
  );
  if (existing !== null) {
    assertConsultationRowExact(
      {
        scopeCanonical: String(existing.scope_canonical),
        handleCanonical: String(existing.handle_canonical),
        projectionId: String(existing.projection_id),
        offset: Number(existing.byte_offset),
        actualLength: Number(existing.actual_length),
        sliceSha256: String(existing.slice_sha256),
        grantsCanonical: String(existing.grants_canonical),
      },
      fields,
    );
    return record;
  }
  await assertFixtureConsultationCapacity(tx, input.scope.operationId);
  assertFixtureRowFits('fixture_consultation', {
    operationId: input.scope.operationId, consultationId: record.consultationId,
    scopeCanonical: fields.scopeCanonical, handleCanonical: fields.handleCanonical,
    projectionId: fields.projectionId, byteOffset: fields.offset, actualLength: fields.actualLength,
    sliceSha256: fields.sliceSha256, grantsCanonical: fields.grantsCanonical,
  });
  await exec(tx, sql`
    INSERT INTO fixture_consultation (
      operation_id, consultation_id, scope_canonical, handle_canonical,
      projection_id, byte_offset, actual_length, slice_sha256, grants_canonical
    ) VALUES (
      ${input.scope.operationId}, ${record.consultationId}, ${fields.scopeCanonical}, ${fields.handleCanonical},
      ${fields.projectionId}, ${fields.offset}, ${fields.actualLength}, ${fields.sliceSha256},
      ${fields.grantsCanonical}
    )
  `);
  return record;
}

export type StoreFixtureBodyInput = Readonly<{
  scope: MissionScope;
  binding: ValidatedBodyBinding;
}>;

export async function storeFixtureBody(tx: Transaction, input: StoreFixtureBodyInput): Promise<BodyRef> {
  const operation = await lockRunningOperation(tx, input.scope);
  if (operation.phase !== 'running') {
    fail('not-eligible');
  }
  const stage = await retainedStageFor(tx, input.scope);
  const b = input.binding;
  if (
    b.stageId !== stage.id ||
    b.fence !== stage.fence ||
    b.sceneId !== operation.sceneId ||
    JSON.stringify(b.view) !== operation.baseViewCanonical ||
    b.scope.operationId !== input.scope.operationId ||
    b.scope.missionId !== input.scope.missionId
  ) {
    fail('conflict');
  }
  const commitment = commitmentFixtureBody({
    bodyId: b.body.id,
    scope: b.scope,
    view: b.view,
    stageId: b.stageId,
    fence: b.fence,
    selected: b.selected,
    evidence: b.evidence,
    sceneId: b.sceneId,
    title: b.title,
    paragraphs: b.paragraphs,
  });
  if (commitment.digest !== b.body.digest) {
    fail('conflict');
  }
  const existing = await queryOne(
    tx,
    sql`SELECT body_digest, canonical_original FROM fixture_body WHERE operation_id = ${input.scope.operationId} FOR UPDATE`,
  );
  if (existing !== null) {
    if (String(existing.body_digest) === commitment.digest && String(existing.canonical_original) === commitment.canonical) {
      return b.body;
    }
    fail('conflict');
  }
  assertFixtureRowFits('fixture_body', {
    operationId: input.scope.operationId, bodyDigest: commitment.digest, canonicalOriginal: commitment.canonical,
  });
  await exec(tx, sql`
    INSERT INTO fixture_body (operation_id, body_digest, canonical_original)
    VALUES (${input.scope.operationId}, ${commitment.digest}, ${commitment.canonical})
  `);
  return b.body;
}

export type StoreFixtureResultInput = Readonly<{
  scope: MissionScope;
  binding: ValidatedResultBinding;
}>;

/**
 * Store the result ONLY after the real public seal exists: the persisted library_seal row for the
 * operation's stage must carry the exact seal ID/digest and bind the retained body. Persists the
 * immutable result and resultBindingDigest and moves running -> result-ready atomically.
 */
export async function storeFixtureResult(tx: Transaction, input: StoreFixtureResultInput): Promise<ResultRef> {
  const operation = await lockRunningOperation(tx, input.scope);
  const b = input.binding;
  if (b.outcome !== 'fixture-success') {
    fail('not-eligible');
  }
  if (b.sceneId !== operation.sceneId || JSON.stringify(b.view) !== operation.baseViewCanonical) {
    fail('conflict');
  }
  const commitment = commitmentFixtureResult({
    resultId: b.result.id,
    scope: b.scope,
    view: b.view,
    body: b.body,
    seal: b.seal,
    sceneId: b.sceneId,
  });
  if (commitment.digest !== b.result.digest) {
    fail('conflict');
  }
  const existing = await queryOne(
    tx,
    sql`SELECT result_digest, canonical_original FROM fixture_result WHERE operation_id = ${input.scope.operationId} FOR UPDATE`,
  );
  if (existing !== null) {
    if (
      String(existing.result_digest) === commitment.digest &&
      String(existing.canonical_original) === commitment.canonical &&
      operation.resultBindingDigest === commitment.digest
    ) {
      return b.result;
    }
    fail('conflict');
  }
  if (operation.phase !== 'running') {
    fail('not-eligible');
  }
  const stage = await retainedStageFor(tx, input.scope);
  const bodyRow = await queryOne(
    tx,
    sql`SELECT body_digest, canonical_original FROM fixture_body WHERE operation_id = ${input.scope.operationId}`,
  );
  if (bodyRow === null) {
    fail('not-found');
  }
  const storedBody = parseStoredFixtureBodyCanonical(
    String(bodyRow.canonical_original),
    parseSha256(String(bodyRow.body_digest)),
  );
  if (storedBody.bodyId !== b.body.id || storedBody.digest !== b.body.digest) {
    fail('conflict');
  }
  const sealRow = await queryOne(
    tx,
    sql`SELECT stage_id, id, digest, fence, body_ref_id, body_digest FROM library_seal WHERE stage_id = ${stage.id}`,
  );
  assertResultSealEvidence(
    sealRow === null
      ? null
      : {
          stageId: String(sealRow.stage_id),
          id: String(sealRow.id),
          digest: String(sealRow.digest),
          fence: Number(sealRow.fence),
          bodyRefId: String(sealRow.body_ref_id),
          bodyDigest: String(sealRow.body_digest),
        },
    {
      stageId: stage.id,
      fence: storedBody.fence,
      sealId: b.seal.id,
      sealDigest: b.seal.digest,
      bodyId: storedBody.bodyId,
      bodyDigest: storedBody.digest,
    },
  );
  assertPhaseTransition('running', 'result-ready');
  assertFixtureRowFits('fixture_result', {
    operationId: input.scope.operationId, resultDigest: commitment.digest, canonicalOriginal: commitment.canonical,
  });
  await exec(tx, sql`
    INSERT INTO fixture_result (operation_id, result_digest, canonical_original)
    VALUES (${input.scope.operationId}, ${commitment.digest}, ${commitment.canonical})
  `);
  await assertFixtureUpdateFits(
    tx, 'fixture_operation', { id: input.scope.operationId },
    { phase: 'result-ready', resultBindingDigest: commitment.digest },
  );
  await exec(tx, sql`
    UPDATE fixture_operation SET phase = 'result-ready', result_binding_digest = ${commitment.digest}
    WHERE id = ${input.scope.operationId} AND phase = 'running'
  `);
  return b.result;
}

type ParsedFixtureBody = Readonly<{
  bodyId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  stageId: UUID;
  fence: number;
  selected: readonly ArtifactRef[];
  evidence: readonly EvidenceRef[];
  sceneId: UUID;
  title: string;
  paragraphs: readonly string[];
  digest: Sha256;
}>;

export function parseStoredFixtureBodyCanonical(
  canonical: string,
  expectedDigest: Sha256,
): ParsedFixtureBody {
  const digest = createHash('sha256').update(canonical).digest('hex') as Sha256;
  if (digest !== expectedDigest) {
    fail('corrupt');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(canonical);
  } catch {
    fail('corrupt');
  }
  if (!Array.isArray(parsed) || parsed.length !== 11 || parsed[0] !== 'library.fixture.body.v1') {
    fail('corrupt');
  }
  const bodyId = parseUuid(parsed[1]);
  const scope = parseMissionScope(
    (() => {
      const raw = parsed[2];
      if (!Array.isArray(raw) || raw.length !== 4) {
        fail('corrupt');
      }
      return {
        ownerId: raw[0],
        campaignId: raw[1],
        operationId: raw[2],
        missionId: raw[3],
      };
    })(),
  );
  const view = parseKnowledgeView(
    (() => {
      const raw = parsed[3];
      if (!Array.isArray(raw) || raw.length !== 2) {
        fail('corrupt');
      }
      return {
        storyRoot: {
          libraryId: raw[0][0],
          rootId: raw[0][1],
          digest: raw[0][2],
          format: raw[0][3],
        },
        attachments: {
          id: raw[1][0],
          digest: raw[1][1],
        },
      };
    })(),
  );
  const stageId = parseUuid(parsed[4]);
  const fence = Number(parsed[5]);
  if (!Number.isInteger(fence) || fence < 0) {
    fail('corrupt');
  }
  const selected = (parsed[6] as unknown[]).map((entry) => {
    const row = entry as [UUID, UUID, UUID];
    return parseArtifactRef({ stageId: row[0], artifactId: row[1], versionId: row[2] });
  });
  const evidence = (parsed[7] as unknown[]).map((entry) => parseEvidenceFromTuple(entry));
  const sceneId = parseUuid(parsed[8]);
  const title = parseTitle(parsed[9]);
  const paragraphs = (parsed[10] as unknown[]).map((entry) => String(entry));
  return {
    bodyId,
    scope,
    view,
    stageId,
    fence,
    selected,
    evidence,
    sceneId,
    title,
    paragraphs,
    digest,
  };
}

type ParsedFixtureResult = Readonly<{
  resultId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  body: BodyRef;
  seal: StageSealRef;
  sceneId: UUID;
  digest: Sha256;
}>;

export function parseStoredFixtureResultCanonical(
  canonical: string,
  expectedDigest: Sha256,
): ParsedFixtureResult {
  const digest = createHash('sha256').update(canonical).digest('hex') as Sha256;
  if (digest !== expectedDigest) {
    fail('corrupt');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(canonical);
  } catch {
    fail('corrupt');
  }
  if (!Array.isArray(parsed) || parsed.length !== 8 || parsed[0] !== 'library.fixture.result.v1') {
    fail('corrupt');
  }
  const resultId = parseUuid(parsed[1]);
  const scopeTuple = parsed[2] as [AccountId, UUID, UUID, UUID];
  const scope = parseMissionScope({
    ownerId: parseAccountId(scopeTuple[0]),
    campaignId: parseUuid(scopeTuple[1]),
    operationId: parseUuid(scopeTuple[2]),
    missionId: parseUuid(scopeTuple[3]),
  });
  const viewTuple = parsed[3] as [
    [UUID, UUID, Sha256, 'library.root.v1'],
    [UUID, Sha256],
  ];
  const view = parseKnowledgeView({
    storyRoot: {
      libraryId: viewTuple[0][0],
      rootId: viewTuple[0][1],
      digest: parseSha256(viewTuple[0][2]),
      format: viewTuple[0][3],
    },
    attachments: {
      id: viewTuple[1][0],
      digest: parseSha256(viewTuple[1][1]),
    },
  });
  const bodyTuple = parsed[4] as [UUID, Sha256];
  const sealTuple = parsed[5] as [UUID, Sha256];
  const body = parseBodyRef({ id: bodyTuple[0], digest: bodyTuple[1] });
  const seal = parseStageSealRef({ id: sealTuple[0], digest: sealTuple[1] });
  const sceneId = parseUuid(parsed[6]);
  if (parsed[7] !== 'fixture-success') {
    fail('corrupt');
  }
  return { resultId, scope, view, body, seal, sceneId, digest };
}

function parseEvidenceFromTuple(entry: unknown): EvidenceRef {
  if (!Array.isArray(entry)) {
    fail('corrupt');
  }
  if (entry[0] === 'reserved-scene.v1') {
    return parseEvidenceRef({ kind: 'reserved-scene', sceneId: entry[1] });
  }
  const handleView = entry[0][0];
  const handle: SourceHandle = parseSourceHandle({
    view: {
      storyRoot: {
        libraryId: handleView[0][0],
        rootId: handleView[0][1],
        digest: handleView[0][2],
        format: handleView[0][3],
      },
      attachments: {
        id: handleView[1][0],
        digest: handleView[1][1],
      },
    },
    attachmentId: entry[0][1],
    memberVersionId: entry[0][2],
  });
  return parseEvidenceRef({
    handle,
    relation: entry[1],
    projectionId: entry[2] as ProjectionId,
    offset: entry[3],
    length: entry[4],
    consultationId: entry[5],
    sliceSha256: entry[6],
  });
}