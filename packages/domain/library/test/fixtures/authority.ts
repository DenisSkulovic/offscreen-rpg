import { sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type {
  AccountId,
  AdoptionRef,
  BodyRef,
  GrantTuple,
  InvocationId,
  KnowledgeView,
  MissionScope,
  PreparedRef,
  Purpose,
  ResultRef,
  ScopedRevision,
  SourceHandle,
  UUID,
} from '@offscreen/library/contracts';
import {
  parseAdoptionRef,
  parseConsultationRecord,
  parseEvidenceRef,
  parseClientKey,
  parseGrantTuple,
  parseKnowledgeView,
  parseMissionScope,
  parsePreparedRef,
  parseResultRef,
  parseScopedRevision,
  parseSha256,
  parseSourceHandle,
  parseUuid,
} from '@offscreen/library/contracts';
import type {
  AttachmentControlBinding,
  AuthorityPort,
  CustodyBinding,
  EligibleBinding,
  HistoricalAdoptionBinding,
  InvocationBinding,
  OpeningBinding,
  OperationReservation,
  ReferenceBinding,
  ReleaseControlBinding,
} from '@offscreen/library/server';
import { LibraryError } from '@offscreen/library/server';
import {
  type ContinuationSourceCapture,
  type OpeningSourceCapture,
  type ReferenceSourceCapture,
  assertOperationBoundToIntent,
  loadFixtureCampaignForShare,
  loadFixtureCampaignPlain,
  loadFixtureIntentPlain,
  loadFixtureIntentPlainOrNull,
  loadFixtureOperationForUpdate,
  loadFixtureOperationPlain,
  loadFixtureOwnerPlain,
  lockFixtureIntentRow,
  lockFixtureOwnerForShare,
  parseJsonCapture,
  type FixtureIntentRow,
  type FixtureOperationRow,
} from './admission.js';
import {
  assertActorOwns,
  assertTrustedActor,
  sortedPermissionLockOrder,
  validateAttachPermissionRow,
  validateAuthorPermissionRow,
  type StoredPermissionRow,
} from './authority-checks.js';
import { canonicalKnowledgeViewText } from './canonical.js';
import {
  parseStoredFixtureBodyCanonical,
  parseStoredFixtureResultCanonical,
} from './mission.js';

type SqlRow = Record<string, unknown>;

function fail(code: 'not-found' | 'conflict' | 'not-eligible' | 'limit-exceeded' | 'corrupt'): never {
  throw new LibraryError(code);
}

async function queryOne(tx: Transaction, statement: ReturnType<typeof sql>): Promise<SqlRow | null> {
  const result = await tx.execute(statement as never);
  const rows = result.rows as SqlRow[];
  return rows[0] ?? null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail('corrupt');
  }
}

function parseGrants(text: string): readonly GrantTuple[] {
  const parsed = parseJson(text);
  if (!Array.isArray(parsed)) {
    fail('corrupt');
  }
  return parsed.map((entry) => parseGrantTuple(entry));
}

function strictViewText(text: string): KnowledgeView {
  const raw = parseJson(text);
  if (canonicalKnowledgeViewText(raw) !== text) {
    fail('corrupt');
  }
  return parseKnowledgeView(raw);
}

function sameScope(left: MissionScope, right: MissionScope): boolean {
  return (
    left.ownerId === right.ownerId &&
    left.campaignId === right.campaignId &&
    left.operationId === right.operationId &&
    left.missionId === right.missionId
  );
}

function readOpeningBinding(intentRow: FixtureIntentRow): OpeningBinding {
  const capture = parseJsonCapture<OpeningSourceCapture>(intentRow.sourceCapture);
  const reservation = capture.reservation;
  if (reservation.base.kind !== 'opening') {
    fail('corrupt');
  }
  return {
    intentId: intentRow.id,
    ownerId: intentRow.ownerId,
    clientKey: parseClientKey(intentRow.clientKey),
    requestDigest: parseSha256(intentRow.requestDigest),
    requestCanonical: intentRow.originalRequest,
    reservation: { ...reservation, base: reservation.base },
    entries: capture.entries,
    attachments: capture.attachments,
  };
}

function readReferenceBinding(intentRow: FixtureIntentRow): ReferenceBinding {
  const capture = parseJsonCapture<ReferenceSourceCapture>(intentRow.sourceCapture);
  const reservation = capture.reservation;
  return {
    intentId: intentRow.id,
    authorId: intentRow.ownerId,
    clientKey: parseClientKey(intentRow.clientKey),
    budgetId: reservation.budgetId,
    libraryId: reservation.libraryId,
    namespace: reservation.namespace,
    purpose: reservation.purpose,
    predecessor: reservation.predecessor as ReferenceBinding['predecessor'],
    rootId: reservation.rootId,
    releaseId: reservation.releaseId,
    label: reservation.label,
    requestDigest: parseSha256(intentRow.requestDigest),
    requestCanonical: intentRow.originalRequest,
    permission: reservation.permission,
    entries: capture.entries,
  };
}

function mapPermissionRow(row: SqlRow): StoredPermissionRow {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    permissionKind: String(row.permission_kind),
    purpose: String(row.purpose),
    collectionId: String(row.collection_id),
    releaseId: row.release_id === null || row.release_id === undefined ? null : String(row.release_id),
    reservedCollectionId:
      row.reserved_collection_id === null || row.reserved_collection_id === undefined
        ? null
        : String(row.reserved_collection_id),
    enabled: Boolean(row.enabled),
    epoch: Number(row.epoch),
  };
}

/** Exact permission row under its own FOR SHARE lock (rank after owner/intent, before D02 collection/release locks). */
async function lockPermissionRow(tx: Transaction, permissionId: string): Promise<StoredPermissionRow | null> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, permission_kind, purpose, collection_id, release_id, reserved_collection_id, enabled, epoch
        FROM fixture_publisher_permission WHERE id = ${permissionId} FOR SHARE`,
  );
  return row === null ? null : mapPermissionRow(row);
}

/** Intent original binding: stored ids must equal the reservation captured at reserve time. */
function assertOpeningIntentBinding(intent: FixtureIntentRow, binding: OpeningBinding): void {
  const reservation = binding.reservation;
  if (
    intent.kind !== 'opening' ||
    reservation.intentId !== intent.id ||
    reservation.scope.ownerId !== intent.ownerId ||
    reservation.scope.operationId !== intent.reservedOperationId ||
    reservation.scope.campaignId !== intent.reservedCampaignId ||
    reservation.requestDigest !== intent.requestDigest ||
    reservation.clientKey !== intent.clientKey
  ) {
    fail('corrupt');
  }
}

/** Locate intent owner without locking, lock owner, then lock and recheck the intent. */
async function lockIntentOwnerFirst(
  tx: Transaction,
  actor: AccountId,
  intentId: UUID,
  kind: 'opening' | 'reference',
): Promise<FixtureIntentRow> {
  const located = await loadFixtureIntentPlainOrNull(tx, intentId);
  if (located === null || located.kind !== kind) {
    fail('not-found');
  }
  assertActorOwns(actor, located.ownerId);
  const owner = await lockFixtureOwnerForShare(tx, located.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const locked = await lockFixtureIntentRow(tx, intentId);
  if (
    locked.id !== located.id ||
    locked.ownerId !== located.ownerId ||
    locked.kind !== located.kind ||
    locked.requestDigest !== located.requestDigest ||
    locked.sourceCapture !== located.sourceCapture
  ) {
    fail('conflict');
  }
  if (locked.state === 'terminated') {
    fail('not-eligible');
  }
  return locked;
}

type OperationContext = Readonly<{
  operation: FixtureOperationRow;
  intent: FixtureIntentRow;
  reservation: OperationReservation;
}>;

function bindOperation(
  actor: AccountId,
  scope: MissionScope,
  operation: FixtureOperationRow,
  intent: FixtureIntentRow,
): OperationContext {
  assertActorOwns(actor, scope.ownerId);
  if (
    operation.ownerId !== scope.ownerId ||
    operation.campaignId !== scope.campaignId ||
    operation.id !== scope.operationId ||
    operation.reservedMissionId !== scope.missionId
  ) {
    fail('not-found');
  }
  assertOperationBoundToIntent(operation, intent);
  const source = parseJsonCapture<OpeningSourceCapture | ContinuationSourceCapture>(intent.sourceCapture);
  const captured = source.reservation;
  if (captured.base.kind === 'continuation') {
    if (canonicalKnowledgeViewText(captured.base.view) !== operation.baseViewCanonical) {
      fail('corrupt');
    }
  }
  const grants = parseGrants(operation.grantVector);
  const reservation: OperationReservation = {
    budgetId: operation.budgetId,
    scope: {
      ownerId: operation.ownerId,
      campaignId: operation.campaignId,
      operationId: operation.id,
      missionId: operation.reservedMissionId,
    },
    sceneId: operation.sceneId,
    libraryId: captured.libraryId,
    namespace: captured.namespace,
    intentId: operation.intentId,
    clientKey: captured.clientKey,
    requestDigest: captured.requestDigest,
    base:
      captured.base.kind === 'opening'
        ? captured.base
        : { kind: 'continuation', view: operation.baseView, grants },
  };
  return { operation, intent, reservation };
}

/** WRITE order: owner (share) -> campaign (share) -> operation (update); intent capture read unlocked. */
async function lockOperationForScope(
  tx: Transaction,
  actor: AccountId,
  scope: MissionScope,
): Promise<OperationContext & { campaign: Awaited<ReturnType<typeof loadFixtureCampaignForShare>> }> {
  assertActorOwns(actor, scope.ownerId);
  const owner = await lockFixtureOwnerForShare(tx, scope.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const campaign = await loadFixtureCampaignForShare(tx, scope.campaignId, scope.ownerId);
  const operation = await loadFixtureOperationForUpdate(tx, scope.operationId);
  const intent = await loadFixtureIntentPlain(tx, operation.intentId);
  return { ...bindOperation(actor, scope, operation, intent), campaign };
}

/** READ-ONLY: ordinary SELECTs only. */
async function readOperationForScope(
  tx: Transaction,
  actor: AccountId,
  scope: MissionScope,
): Promise<OperationContext> {
  assertActorOwns(actor, scope.ownerId);
  const owner = await loadFixtureOwnerPlain(tx, scope.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const operation = await loadFixtureOperationPlain(tx, scope.operationId);
  const intent = await loadFixtureIntentPlain(tx, operation.intentId);
  return bindOperation(actor, scope, operation, intent);
}

async function loadInvocationBinding(
  tx: Transaction,
  scope: MissionScope,
  invocationId: InvocationId,
): Promise<InvocationBinding> {
  const row = await queryOne(
    tx,
    sql`SELECT operation_id, invocation_id, mission_id, stage_id, expected_fence, mutation_digest, scope_canonical
        FROM fixture_invocation
        WHERE operation_id = ${scope.operationId} AND invocation_id = ${invocationId}`,
  );
  if (row === null) {
    fail('not-found');
  }
  const boundScope = parseMissionScope(parseJson(String(row.scope_canonical)));
  if (!sameScope(boundScope, scope)) {
    fail('not-found');
  }
  return {
    scope: boundScope,
    invocationId,
    stageId: row.stage_id as UUID,
    expectedFence: Number(row.expected_fence),
    requestDigest: row.mutation_digest as InvocationBinding['requestDigest'],
  };
}

async function readConsultation(
  tx: Transaction,
  scope: MissionScope,
  id: UUID,
): Promise<ReturnType<typeof parseConsultationRecord>> {
  const row = await queryOne(
    tx,
    sql`SELECT consultation_id, scope_canonical, handle_canonical, projection_id,
               byte_offset, actual_length, slice_sha256, grants_canonical
        FROM fixture_consultation
        WHERE operation_id = ${scope.operationId} AND consultation_id = ${id}`,
  );
  if (row === null) {
    fail('not-found');
  }
  const boundScope = parseMissionScope(parseJson(String(row.scope_canonical)));
  if (!sameScope(boundScope, scope)) {
    fail('not-found');
  }
  const grants = parseJson(String(row.grants_canonical));
  if (!Array.isArray(grants)) {
    fail('corrupt');
  }
  return parseConsultationRecord({
    consultationId: row.consultation_id,
    scope: boundScope,
    handle: parseSourceHandle(parseJson(String(row.handle_canonical))),
    projectionId: row.projection_id,
    offset: Number(row.byte_offset),
    actualLength: Number(row.actual_length),
    sliceSha256: row.slice_sha256,
    capturedGrantTuples: grants.map((grant: unknown) => parseGrantTuple(grant)),
  });
}

function parsePassage(text: string): { handle: SourceHandle; passage: ScopedRevision } {
  const raw = parseJson(text) as { handle?: unknown; passage?: unknown } | null;
  if (raw === null || typeof raw !== 'object') {
    fail('corrupt');
  }
  return { handle: parseSourceHandle(raw.handle), passage: parseScopedRevision(raw.passage) };
}

/**
 * Trusted synthetic actor identity supplied by composeFixture. It is never taken from
 * operation arguments; every method refuses scope/intent owners that differ from it.
 */
export function createFixtureAuthority(trustedActor: AccountId): AuthorityPort {
  const actor = assertTrustedActor(trustedActor) as AccountId;
  return {
    async lockOpening(tx, intentId) {
      const intent = await lockIntentOwnerFirst(tx, actor, intentId, 'opening');
      const binding = readOpeningBinding(intent);
      assertOpeningIntentBinding(intent, binding);
      const reservedCollectionId = binding.reservation.libraryId;
      const issuers = binding.attachments.map((attachment) => attachment.issuer);
      const rows = new Map<string, StoredPermissionRow | null>();
      for (const permissionId of sortedPermissionLockOrder(issuers)) {
        rows.set(permissionId, await lockPermissionRow(tx, permissionId));
      }
      const verified = binding.attachments.map((attachment) => {
        const permission = validateAttachPermissionRow(
          attachment.issuer,
          rows.get(attachment.issuer.permissionId) ?? null,
          { ownerId: intent.ownerId, reservedCollectionId },
        );
        return { ...attachment, issuer: { ...permission, releaseId: attachment.issuer.releaseId } };
      });
      return { ...binding, attachments: verified };
    },

    async lockReference(tx, intentId) {
      const intent = await lockIntentOwnerFirst(tx, actor, intentId, 'reference');
      const binding = readReferenceBinding(intent);
      if (
        intent.reservedReferenceReleaseId !== binding.releaseId ||
        binding.permission.libraryId !== binding.libraryId ||
        binding.permission.purpose !== binding.purpose
      ) {
        fail('corrupt');
      }
      const row = await lockPermissionRow(tx, binding.permission.permissionId);
      const permission = validateAuthorPermissionRow(binding.permission, row, { ownerId: intent.ownerId });
      return { ...binding, permission };
    },

    async lockEligible(tx, input) {
      const { operation, reservation, campaign } = await lockOperationForScope(tx, actor, input.scope);
      const grants = parseGrants(operation.grantVector);
      if (canonicalKnowledgeViewText(input.expectedView) !== operation.baseViewCanonical) {
        fail('conflict');
      }
      if (campaign.activeOperationId !== operation.id) {
        fail('not-eligible');
      }
      const phase = operation.phase;
      if (input.action === 'admit-capacity' && phase !== 'admitting') {
        fail('not-eligible');
      }
      if (
        (input.action === 'reserve' ||
          input.action === 'dispatch' ||
          input.action === 'settle' ||
          input.action === 'seal') &&
        phase !== 'running'
      ) {
        fail('not-eligible');
      }
      if ((input.action === 'prepare' || input.action === 'adopt') && phase !== 'result-ready') {
        fail('not-eligible');
      }
      if (phase === 'published' || phase === 'terminated') {
        fail('not-eligible');
      }
      let invocation: InvocationBinding | null = null;
      if (input.action === 'reserve' || input.action === 'dispatch' || input.action === 'settle') {
        invocation = await loadInvocationBinding(tx, input.scope, input.invocationId);
      }
      let result: ResultRef | null = null;
      if (input.action === 'prepare' || input.action === 'adopt') {
        const resultRow = await queryOne(
          tx,
          sql`SELECT result_digest, canonical_original FROM fixture_result WHERE operation_id = ${operation.id}`,
        );
        if (resultRow === null) {
          fail('not-found');
        }
        const storedDigest = parseSha256(String(resultRow.result_digest));
        const stored = parseStoredFixtureResultCanonical(String(resultRow.canonical_original), storedDigest);
        // Binding is the actual stored result ID and digest (never operation.id).
        if (operation.resultBindingDigest === null || operation.resultBindingDigest !== storedDigest) {
          fail('corrupt');
        }
        if (!sameScope(stored.scope, input.scope)) {
          fail('corrupt');
        }
        result = parseResultRef({ id: stored.resultId, digest: storedDigest });
      }
      return {
        reservation,
        view: operation.baseView,
        grants,
        phase: phase as EligibleBinding['phase'],
        activeOperationId: operation.id,
        creativePermission: 'descriptive',
        invocation,
        result,
      } satisfies EligibleBinding;
    },

    async checkRead(tx, input) {
      if (input.kind === 'mission') {
        const { operation } = await readOperationForScope(tx, actor, input.scope);
        if (operation.phase !== 'running') {
          fail('not-eligible');
        }
        const campaign = await loadFixtureCampaignPlain(tx, operation.campaignId, operation.ownerId);
        if (campaign.activeOperationId !== operation.id) {
          fail('not-eligible');
        }
        if (canonicalKnowledgeViewText(input.view) !== operation.baseViewCanonical) {
          fail('conflict');
        }
        return {
          kind: 'mission',
          scope: input.scope,
          view: operation.baseView,
          grants: parseGrants(operation.grantVector),
          phase: 'running',
          activeOperationId: operation.id,
          ownerId: operation.ownerId,
        };
      }
      assertActorOwns(actor, input.campaign.ownerId);
      const owner = await loadFixtureOwnerPlain(tx, input.campaign.ownerId);
      if (!owner.enabled) {
        fail('not-eligible');
      }
      const scene = await queryOne(
        tx,
        sql`SELECT id, operation_id, post_view, passage_handle, adoption_refs
            FROM fixture_scene
            WHERE id = ${input.sceneId} AND campaign_id = ${input.campaign.campaignId}
              AND owner_id = ${input.campaign.ownerId}`,
      );
      if (scene === null) {
        fail('not-found');
      }
      const operation = await loadFixtureOperationPlain(tx, scene.operation_id as UUID);
      if (
        operation.ownerId !== input.campaign.ownerId ||
        operation.campaignId !== input.campaign.campaignId ||
        operation.sceneId !== input.sceneId
      ) {
        fail('corrupt');
      }
      const postViewText = String(scene.post_view);
      const view = strictViewText(postViewText);
      if (canonicalKnowledgeViewText(input.view) !== postViewText) {
        fail('conflict');
      }
      const { handle, passage } = parsePassage(String(scene.passage_handle));
      return {
        kind: 'history',
        campaign: input.campaign,
        sceneId: input.sceneId,
        operationId: operation.id,
        view,
        passageHandle: handle,
        passage,
        adoption: parseAdoptionRef(parseJson(String(scene.adoption_refs))),
      };
    },

    async lockCustody(tx, scope) {
      // Terminated scope is recognized (phase returned) without restoring eligibility; a
      // disabled owner or non-matching scope is denied and custody stays held by the caller.
      const { operation, reservation } = await lockOperationForScope(tx, actor, scope);
      return {
        scope,
        reservation,
        view: operation.baseView,
        phase: operation.phase,
        ownerId: operation.ownerId,
      } satisfies CustodyBinding;
    },

    async checkConsultations(tx, scope, ids) {
      await readOperationForScope(tx, actor, scope);
      const records = [];
      for (const id of ids) {
        records.push(await readConsultation(tx, scope, id));
      }
      return records;
    },

    async lockReleaseControl(tx, releaseId) {
      // Author-only: resolve the exact release through its stored reference intent.
      const rows = (
        await tx.execute(
          sql`SELECT id FROM fixture_intent
              WHERE kind = 'reference' AND reserved_reference_release_id = ${releaseId} LIMIT 2` as never,
        )
      ).rows as SqlRow[];
      if (rows.length !== 1) {
        fail(rows.length === 0 ? 'not-found' : 'corrupt');
      }
      const located = await loadFixtureIntentPlain(tx, rows[0]!.id as UUID);
      assertActorOwns(actor, located.ownerId);
      const owner = await lockFixtureOwnerForShare(tx, located.ownerId);
      if (!owner.enabled) {
        fail('not-eligible');
      }
      const intent = await lockFixtureIntentRow(tx, located.id);
      if (intent.state === 'terminated' || intent.ownerId !== located.ownerId) {
        fail('not-eligible');
      }
      const binding = readReferenceBinding(intent);
      if (binding.releaseId !== releaseId || intent.reservedReferenceReleaseId !== releaseId) {
        fail('corrupt');
      }
      const row = await lockPermissionRow(tx, binding.permission.permissionId);
      const permission = validateAuthorPermissionRow(binding.permission, row, { ownerId: intent.ownerId });
      if (permission.libraryId !== binding.libraryId || permission.purpose !== binding.purpose) {
        fail('not-eligible');
      }
      return {
        ownerId: intent.ownerId,
        libraryId: permission.libraryId,
        releaseId,
        purpose: permission.purpose,
        permission,
      };
    },

    async lockAttachmentControl(tx, ownedCampaign, setId, attachmentId) {
      assertActorOwns(actor, ownedCampaign.ownerId);
      const owner = await lockFixtureOwnerForShare(tx, ownedCampaign.ownerId);
      if (!owner.enabled) {
        fail('not-eligible');
      }
      const campaign = await loadFixtureCampaignForShare(tx, ownedCampaign.campaignId, ownedCampaign.ownerId);
      const captureRow = await queryOne(
        tx,
        sql`SELECT id FROM fixture_intent
            WHERE reserved_campaign_id = ${ownedCampaign.campaignId} AND kind = 'opening' LIMIT 1`,
      );
      if (captureRow === null) {
        fail('not-found');
      }
      const intent = await loadFixtureIntentPlain(tx, captureRow.id as UUID);
      if (intent.ownerId !== ownedCampaign.ownerId) {
        fail('not-found');
      }
      const binding = readOpeningBinding(intent);
      if (binding.reservation.base.attachmentSetId !== setId) {
        fail('not-found');
      }
      const attachment = binding.attachments.find((entry) => entry.attachmentId === attachmentId);
      if (attachment === undefined) {
        fail('not-found');
      }
      return {
        campaign: ownedCampaign,
        view: strictViewText(campaign.currentView),
        setId: binding.reservation.base.attachmentSetId,
        attachmentId: attachment.attachmentId,
        releaseId: attachment.releaseId,
        activeOperationId: campaign.activeOperationId,
      } satisfies AttachmentControlBinding;
    },

    async checkBody(tx, scope, body) {
      const { operation } = await readOperationForScope(tx, actor, scope);
      const row = await queryOne(
        tx,
        sql`SELECT body_digest, canonical_original FROM fixture_body WHERE operation_id = ${scope.operationId}`,
      );
      if (row === null) {
        fail('not-found');
      }
      const storedDigest = parseSha256(String(row.body_digest));
      const stored = parseStoredFixtureBodyCanonical(String(row.canonical_original), storedDigest);
      if (body.digest !== storedDigest || stored.bodyId !== body.id) {
        fail('not-found');
      }
      if (!sameScope(stored.scope, scope)) {
        fail('not-found');
      }
      if (canonicalKnowledgeViewText(stored.view) !== operation.baseViewCanonical) {
        fail('corrupt');
      }
      const consultations = [];
      for (const evidence of stored.evidence) {
        if ('kind' in evidence) {
          continue;
        }
        const record = await readConsultation(tx, scope, evidence.consultationId);
        if (
          record.projectionId !== evidence.projectionId ||
          record.offset !== evidence.offset ||
          record.actualLength !== evidence.length ||
          record.sliceSha256 !== evidence.sliceSha256
        ) {
          fail('not-found');
        }
        consultations.push(record);
      }
      return {
        body: { id: stored.bodyId, digest: storedDigest } as BodyRef,
        scope: stored.scope,
        view: stored.view,
        stageId: stored.stageId,
        fence: stored.fence,
        selected: stored.selected,
        evidence: stored.evidence,
        consultations,
        sceneId: stored.sceneId,
        title: stored.title,
        paragraphs: stored.paragraphs,
      };
    },

    async checkResult(tx, scope, result) {
      const { operation } = await readOperationForScope(tx, actor, scope);
      const row = await queryOne(
        tx,
        sql`SELECT result_digest, canonical_original FROM fixture_result WHERE operation_id = ${scope.operationId}`,
      );
      if (row === null) {
        fail('not-found');
      }
      const storedDigest = parseSha256(String(row.result_digest));
      const stored = parseStoredFixtureResultCanonical(String(row.canonical_original), storedDigest);
      if (result.digest !== storedDigest || stored.resultId !== result.id) {
        fail('not-found');
      }
      if (!sameScope(stored.scope, scope)) {
        fail('not-found');
      }
      if (operation.resultBindingDigest !== null && operation.resultBindingDigest !== storedDigest) {
        fail('corrupt');
      }
      if (canonicalKnowledgeViewText(stored.view) !== operation.baseViewCanonical) {
        fail('corrupt');
      }
      return {
        result: parseResultRef({ id: stored.resultId, digest: storedDigest }),
        body: stored.body,
        seal: stored.seal,
        scope: stored.scope,
        view: stored.view,
        sceneId: stored.sceneId,
        outcome: 'fixture-success',
      };
    },

    async checkHistoricalAdoption(tx, input) {
      const { operation } = await readOperationForScope(tx, actor, input.scope);
      const row = await queryOne(
        tx,
        sql`SELECT id, post_view, result_ref, result_digest, prepared_ref, prepared_digest, passage_handle, adoption_refs
            FROM fixture_scene
            WHERE operation_id = ${operation.id}`,
      );
      if (row === null) {
        fail('not-found');
      }
      if (parseUuid(row.id) !== operation.sceneId) {
        fail('corrupt');
      }
      const result = parseResultRef({ id: parseUuid(row.result_ref), digest: parseSha256(String(row.result_digest)) });
      const prepared = parsePreparedRef({
        id: parseUuid(row.prepared_ref),
        digest: parseSha256(String(row.prepared_digest)),
      });
      // Exact stored prepared ID/digest and result ID/digest; the current active selector is irrelevant.
      if (
        result.id !== input.result.id ||
        result.digest !== input.result.digest ||
        prepared.id !== input.prepared.id ||
        prepared.digest !== input.prepared.digest
      ) {
        fail('not-found');
      }
      const resultRow = await queryOne(
        tx,
        sql`SELECT result_digest FROM fixture_result WHERE operation_id = ${operation.id}`,
      );
      if (resultRow === null || String(resultRow.result_digest) !== result.digest) {
        fail('not-found');
      }
      const view = strictViewText(String(row.post_view));
      const { handle, passage } = parsePassage(String(row.passage_handle));
      return {
        scope: input.scope,
        result,
        prepared,
        sceneId: operation.sceneId,
        view,
        passage,
        passageHandle: handle,
        receipt: parseAdoptionRef(parseJson(String(row.adoption_refs))),
      } satisfies HistoricalAdoptionBinding;
    },
  };
}

/** Missing-row authority: every port method throws LibraryError('not-found') when the scoped row is absent (see fail() and guard checks). */
export const fixtureAuthorityNegative = {
  missingRow: 'not-found' as const,
};