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
  loadFixtureOperationForUpdate,
  lockFixtureAllocationGate,
} from './admission.js';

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

export type IssueFixtureInvocationInput = Readonly<{
  scope: MissionScope;
  stageSnapshot: StageSnapshot;
  invocationId: InvocationId;
  logicalPosition: number;
  request: MutationRequest;
}>;

export async function issueFixtureInvocation(
  tx: Transaction,
  input: IssueFixtureInvocationInput,
): Promise<InvocationBinding> {
  await lockFixtureAllocationGate(tx);
  const operation = await loadFixtureOperationForUpdate(tx, input.scope.operationId);
  assertScopeOnOperation(input.scope, operation);
  if (input.request.expectedFence !== input.stageSnapshot.fence) {
    fail('conflict');
  }
  const commitment = mutationCommitment(input.scope, input.stageSnapshot.stageId, input.request);
  const scopeCanonical = JSON.stringify(input.scope);
  const existing = await queryOne(
    tx,
    sql`SELECT invocation_id, mission_id, stage_id, expected_fence, mutation_digest, scope_canonical
        FROM fixture_invocation
        WHERE operation_id = ${input.scope.operationId} AND invocation_id = ${input.invocationId}
        FOR UPDATE`,
  );
  if (existing !== null) {
    if (
      String(existing.mission_id) !== input.scope.missionId ||
      String(existing.stage_id) !== input.stageSnapshot.stageId ||
      Number(existing.expected_fence) !== input.stageSnapshot.fence ||
      String(existing.mutation_digest) !== commitment.digest ||
      String(existing.scope_canonical) !== scopeCanonical
    ) {
      fail('conflict');
    }
    return {
      scope: input.scope,
      invocationId: input.invocationId,
      stageId: input.stageSnapshot.stageId,
      expectedFence: input.stageSnapshot.fence,
      requestDigest: commitment.digest,
    };
  }
  const countRow = await queryOne(
    tx,
    sql`SELECT count(*)::int AS count FROM fixture_invocation WHERE operation_id = ${input.scope.operationId}`,
  );
  const count = Number(countRow?.count ?? 0);
  if (count >= FIXTURE_MAX_INVOCATIONS_PER_OPERATION) {
    fail('limit-exceeded');
  }
  await assertFixtureInvocationCapacity(tx, input.scope.operationId);
  await exec(tx, sql`
    INSERT INTO fixture_invocation (
      operation_id, invocation_id, mission_id, logical_position,
      stage_id, expected_fence, mutation_digest, scope_canonical
    ) VALUES (
      ${input.scope.operationId},
      ${input.invocationId},
      ${input.scope.missionId},
      ${input.logicalPosition},
      ${input.stageSnapshot.stageId},
      ${input.stageSnapshot.fence},
      ${commitment.digest},
      ${scopeCanonical}
    )
  `);
  return {
    scope: input.scope,
    invocationId: input.invocationId,
    stageId: input.stageSnapshot.stageId,
    expectedFence: input.stageSnapshot.fence,
    requestDigest: commitment.digest,
  };
}

export type RecordFixtureConsultationInput = Readonly<{
  scope: MissionScope;
  record: ConsultationRecord;
}>;

export async function recordFixtureConsultation(
  tx: Transaction,
  input: RecordFixtureConsultationInput,
): Promise<ConsultationRecord> {
  await lockFixtureAllocationGate(tx);
  const operation = await loadFixtureOperationForUpdate(tx, input.scope.operationId);
  assertScopeOnOperation(input.scope, operation);
  if (input.record.actualLength <= 0) {
    fail('limit-exceeded');
  }
  if (
    input.record.scope.ownerId !== input.scope.ownerId ||
    input.record.scope.campaignId !== input.scope.campaignId ||
    input.record.scope.operationId !== input.scope.operationId ||
    input.record.scope.missionId !== input.scope.missionId
  ) {
    fail('conflict');
  }
  const scopeCanonical = JSON.stringify(input.record.scope);
  const handleCanonical = JSON.stringify(input.record.handle);
  const grantsCanonical = JSON.stringify(input.record.capturedGrantTuples);
  const existing = await queryOne(
    tx,
    sql`SELECT consultation_id, scope_canonical, handle_canonical, projection_id,
               byte_offset, actual_length, slice_sha256, grants_canonical
        FROM fixture_consultation
        WHERE operation_id = ${input.scope.operationId} AND consultation_id = ${input.record.consultationId}
        FOR UPDATE`,
  );
  if (existing !== null) {
    if (
      String(existing.scope_canonical) !== scopeCanonical ||
      String(existing.handle_canonical) !== handleCanonical ||
      String(existing.projection_id) !== input.record.projectionId ||
      Number(existing.byte_offset) !== input.record.offset ||
      Number(existing.actual_length) !== input.record.actualLength ||
      String(existing.slice_sha256) !== input.record.sliceSha256 ||
      String(existing.grants_canonical) !== grantsCanonical
    ) {
      fail('conflict');
    }
    return input.record;
  }
  const countRow = await queryOne(
    tx,
    sql`SELECT count(*)::int AS count FROM fixture_consultation WHERE operation_id = ${input.scope.operationId}`,
  );
  const count = Number(countRow?.count ?? 0);
  if (count >= FIXTURE_MAX_CONSULTATIONS_PER_OPERATION) {
    fail('limit-exceeded');
  }
  await assertFixtureConsultationCapacity(tx, input.scope.operationId);
  await exec(tx, sql`
    INSERT INTO fixture_consultation (
      operation_id, consultation_id, scope_canonical, handle_canonical,
      projection_id, byte_offset, actual_length, slice_sha256, grants_canonical
    ) VALUES (
      ${input.scope.operationId},
      ${input.record.consultationId},
      ${scopeCanonical},
      ${handleCanonical},
      ${input.record.projectionId},
      ${input.record.offset},
      ${input.record.actualLength},
      ${input.record.sliceSha256},
      ${grantsCanonical}
    )
  `);
  return input.record;
}

export type StoreFixtureBodyInput = Readonly<{
  scope: MissionScope;
  binding: ValidatedBodyBinding;
}>;

export async function storeFixtureBody(
  tx: Transaction,
  input: StoreFixtureBodyInput,
): Promise<BodyRef> {
  await lockFixtureAllocationGate(tx);
  const operation = await loadFixtureOperationForUpdate(tx, input.scope.operationId);
  assertScopeOnOperation(input.scope, operation);
  const commitment = commitmentFixtureBody({
    bodyId: input.binding.body.id,
    scope: input.binding.scope,
    view: input.binding.view,
    stageId: input.binding.stageId,
    fence: input.binding.fence,
    selected: input.binding.selected,
    evidence: input.binding.evidence,
    sceneId: input.binding.sceneId,
    title: input.binding.title,
    paragraphs: input.binding.paragraphs,
  });
  if (commitment.digest !== input.binding.body.digest) {
    fail('conflict');
  }
  const existing = await queryOne(
    tx,
    sql`SELECT body_digest, canonical_original FROM fixture_body WHERE operation_id = ${input.scope.operationId} FOR UPDATE`,
  );
  if (existing !== null) {
    if (
      String(existing.body_digest) === commitment.digest &&
      String(existing.canonical_original) === commitment.canonical
    ) {
      return input.binding.body;
    }
    fail('conflict');
  }
  await exec(tx, sql`
    INSERT INTO fixture_body (operation_id, body_digest, canonical_original)
    VALUES (${input.scope.operationId}, ${commitment.digest}, ${commitment.canonical})
  `);
  return input.binding.body;
}

export type StoreFixtureResultInput = Readonly<{
  scope: MissionScope;
  binding: ValidatedResultBinding;
}>;

export async function storeFixtureResult(
  tx: Transaction,
  input: StoreFixtureResultInput,
): Promise<ResultRef> {
  await lockFixtureAllocationGate(tx);
  const operation = await loadFixtureOperationForUpdate(tx, input.scope.operationId);
  assertScopeOnOperation(input.scope, operation);
  if (input.binding.outcome !== 'fixture-success') {
    fail('not-eligible');
  }
  const commitment = commitmentFixtureResult({
    resultId: input.binding.result.id,
    scope: input.binding.scope,
    view: input.binding.view,
    body: input.binding.body,
    seal: input.binding.seal,
    sceneId: input.binding.sceneId,
  });
  if (commitment.digest !== input.binding.result.digest) {
    fail('conflict');
  }
  const existing = await queryOne(
    tx,
    sql`SELECT result_digest, canonical_original FROM fixture_result WHERE operation_id = ${input.scope.operationId} FOR UPDATE`,
  );
  if (existing !== null) {
    if (
      String(existing.result_digest) === commitment.digest &&
      String(existing.canonical_original) === commitment.canonical
    ) {
      return input.binding.result;
    }
    fail('conflict');
  }
  await exec(tx, sql`
    INSERT INTO fixture_result (operation_id, result_digest, canonical_original)
    VALUES (${input.scope.operationId}, ${commitment.digest}, ${commitment.canonical})
  `);
  return input.binding.result;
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