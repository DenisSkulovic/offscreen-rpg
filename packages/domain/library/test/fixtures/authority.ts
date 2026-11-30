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
  loadFixtureCampaignForShare,
  loadFixtureIntentForUpdate,
  loadFixtureOperationForUpdate,
  lockFixtureOwnerForShare,
  parseJsonCapture,
  type FixtureOperationRow,
} from './admission.js';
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

function parseGrants(text: string): readonly GrantTuple[] {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    fail('corrupt');
  }
  return parsed.map((entry) => parseGrantTuple(entry));
}

function readOpeningBinding(intentRow: {
  originalRequest: string;
  requestDigest: string;
  sourceCapture: string;
  ownerId: AccountId;
  clientKey: string;
  id: UUID;
}): OpeningBinding {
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
    reservation: {
      ...reservation,
      base: reservation.base,
    },
    entries: capture.entries,
    attachments: capture.attachments,
  };
}

function readReferenceBinding(intentRow: {
  originalRequest: string;
  requestDigest: string;
  sourceCapture: string;
  ownerId: AccountId;
  clientKey: string;
  id: UUID;
}): ReferenceBinding {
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

async function loadOperationReservation(
  tx: Transaction,
  operation: FixtureOperationRow,
): Promise<OperationReservation> {
  const intent = await loadFixtureIntentForUpdate(tx, operation.intentId);
  const grants = parseGrants(operation.grantVector);
  const source = parseJsonCapture<OpeningSourceCapture | ContinuationSourceCapture>(intent.sourceCapture);
  const reservation = source.reservation;
  const scope: MissionScope = {
    ownerId: operation.ownerId,
    campaignId: operation.campaignId,
    operationId: operation.id,
    missionId: reservation.scope.missionId,
  };
  if (reservation.base.kind === 'opening') {
    return {
      ...reservation,
      scope,
      sceneId: operation.sceneId,
      budgetId: operation.budgetId,
    };
  }
  const view =
    operation.phase === 'admitting'
      ? reservation.base.view
      : parseKnowledgeView(JSON.parse(operation.baseView));
  return {
    budgetId: operation.budgetId,
    scope,
    sceneId: operation.sceneId,
    libraryId: reservation.libraryId,
    namespace: reservation.namespace,
    intentId: operation.intentId,
    clientKey: reservation.clientKey,
    requestDigest: reservation.requestDigest,
    base: {
      kind: 'continuation',
      view,
      grants,
    },
  };
}

async function lockIntentByKind(
  tx: Transaction,
  intentId: UUID,
  kind: 'opening' | 'reference',
): Promise<SqlRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, client_key, kind, state, original_request, request_digest, source_capture, issuer_capture
        FROM fixture_intent WHERE id = ${intentId} FOR UPDATE`,
  );
  if (row === null || String(row.kind) !== kind) {
    fail('not-found');
  }
  const owner = await lockFixtureOwnerForShare(tx, row.owner_id as AccountId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  return row;
}

async function lockOperationForScope(
  tx: Transaction,
  scope: MissionScope,
): Promise<FixtureOperationRow> {
  const owner = await lockFixtureOwnerForShare(tx, scope.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const operation = await loadFixtureOperationForUpdate(tx, scope.operationId);
  if (
    operation.ownerId !== scope.ownerId ||
    operation.campaignId !== scope.campaignId ||
    operation.id !== scope.operationId
  ) {
    fail('not-found');
  }
  return operation;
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
  const boundScope = parseMissionScope(JSON.parse(String(row.scope_canonical)));
  if (
    boundScope.ownerId !== scope.ownerId ||
    boundScope.campaignId !== scope.campaignId ||
    boundScope.operationId !== scope.operationId ||
    boundScope.missionId !== scope.missionId
  ) {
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

export function createFixtureAuthority(): AuthorityPort {
  return {
    async lockOpening(tx, intentId) {
      const row = await lockIntentByKind(tx, intentId, 'opening');
      return readOpeningBinding({
        id: row.id as UUID,
        ownerId: row.owner_id as AccountId,
        clientKey: String(row.client_key),
        originalRequest: String(row.original_request),
        requestDigest: String(row.request_digest),
        sourceCapture: String(row.source_capture),
      });
    },

    async lockReference(tx, intentId) {
      const row = await lockIntentByKind(tx, intentId, 'reference');
      return readReferenceBinding({
        id: row.id as UUID,
        ownerId: row.owner_id as AccountId,
        clientKey: String(row.client_key),
        originalRequest: String(row.original_request),
        requestDigest: String(row.request_digest),
        sourceCapture: String(row.source_capture),
      });
    },

    async lockEligible(tx, input) {
      const operation = await lockOperationForScope(tx, input.scope);
      const campaign = await loadFixtureCampaignForShare(tx, operation.campaignId, operation.ownerId);
      const reservation = await loadOperationReservation(tx, operation);
      const grants = parseGrants(operation.grantVector);
      const view = (() => {
        if (reservation.base.kind === 'continuation') {
          return reservation.base.view;
        }
        return input.expectedView;
      })();
      const viewCanonical = JSON.stringify(view);
      const expectedCanonical = JSON.stringify(input.expectedView);
      if (viewCanonical !== expectedCanonical) {
        fail('conflict');
      }
      if (campaign.activeOperationId !== operation.id) {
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
          sql`SELECT result_digest FROM fixture_result WHERE operation_id = ${operation.id}`,
        );
        if (resultRow === null) {
          fail('not-found');
        }
        result = parseResultRef({
          id: operation.id,
          digest: String(resultRow.result_digest),
        });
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
      const eligiblePhase = phase as EligibleBinding['phase'];
      return {
        reservation,
        view,
        grants,
        phase: eligiblePhase,
        activeOperationId: operation.id,
        creativePermission: 'descriptive',
        invocation,
        result,
      } satisfies EligibleBinding;
    },

    async checkRead(tx, input) {
      if (input.kind === 'mission') {
        const operation = await lockOperationForScope(tx, input.scope);
        if (operation.phase !== 'running') {
          fail('not-eligible');
        }
        const campaign = await loadFixtureCampaignForShare(tx, operation.campaignId, operation.ownerId);
        if (campaign.activeOperationId !== operation.id) {
          fail('not-eligible');
        }
        const grants = parseGrants(operation.grantVector);
        return {
          kind: 'mission',
          scope: input.scope,
          view: input.view,
          grants,
          phase: 'running',
          activeOperationId: operation.id,
          ownerId: operation.ownerId,
        };
      }
      const owner = await lockFixtureOwnerForShare(tx, input.campaign.ownerId);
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
      const adoption = parseAdoptionRef(JSON.parse(String(scene.adoption_refs)));
      const passage = parseScopedRevision(JSON.parse(String(scene.passage_handle)).passage);
      const passageHandle = parseSourceHandle(JSON.parse(String(scene.passage_handle)).handle);
      return {
        kind: 'history',
        campaign: input.campaign,
        sceneId: input.sceneId,
        operationId: scene.operation_id as UUID,
        view: input.view,
        passageHandle,
        passage,
        adoption,
      };
    },

    async lockCustody(tx, scope) {
      const operation = await lockOperationForScope(tx, scope);
      const reservation = await loadOperationReservation(tx, operation);
      const view =
        reservation.base.kind === 'continuation'
          ? reservation.base.view
          : parseKnowledgeView(JSON.parse(operation.baseView));
      const owner = await lockFixtureOwnerForShare(tx, operation.ownerId);
      if (!owner.enabled) {
        fail('not-eligible');
      }
      return {
        scope,
        reservation,
        view,
        phase: operation.phase,
        ownerId: operation.ownerId,
      } satisfies CustodyBinding;
    },

    async checkConsultations(tx, scope, ids) {
      await lockOperationForScope(tx, scope);
      const records = [];
      for (const id of ids) {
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
        const boundScope = parseMissionScope(JSON.parse(String(row.scope_canonical)));
        if (
          boundScope.ownerId !== scope.ownerId ||
          boundScope.campaignId !== scope.campaignId ||
          boundScope.operationId !== scope.operationId ||
          boundScope.missionId !== scope.missionId
        ) {
          fail('not-found');
        }
        records.push(
          parseConsultationRecord({
            consultationId: row.consultation_id,
            scope: boundScope,
            handle: parseSourceHandle(JSON.parse(String(row.handle_canonical))),
            projectionId: row.projection_id,
            offset: Number(row.byte_offset),
            actualLength: Number(row.actual_length),
            sliceSha256: row.slice_sha256,
            capturedGrantTuples: JSON.parse(String(row.grants_canonical)).map((grant: unknown) =>
              parseGrantTuple(grant),
            ),
          }),
        );
      }
      return records;
    },

    async lockReleaseControl(tx, releaseId) {
      const row = await queryOne(
        tx,
        sql`SELECT id, owner_id, collection_id, purpose, epoch
            FROM fixture_publisher_permission
            WHERE purpose = 'author' AND collection_id = ${releaseId}
            FOR UPDATE`,
      );
      if (row === null) {
        fail('not-found');
      }
      const owner = await lockFixtureOwnerForShare(tx, row.owner_id as AccountId);
      if (!owner.enabled) {
        fail('not-eligible');
      }
      return {
        ownerId: row.owner_id as AccountId,
        libraryId: row.collection_id as UUID,
        releaseId,
        purpose: row.purpose as Purpose,
        permission: {
          permissionId: row.id as UUID,
          epoch: Number(row.epoch),
          ownerId: row.owner_id as AccountId,
          libraryId: row.collection_id as UUID,
          purpose: row.purpose as Purpose,
        },
      };
    },

    async lockAttachmentControl(tx, ownedCampaign, setId, attachmentId) {
      const owner = await lockFixtureOwnerForShare(tx, ownedCampaign.ownerId);
      if (!owner.enabled) {
        fail('not-eligible');
      }
      const campaign = await loadFixtureCampaignForShare(tx, ownedCampaign.campaignId, ownedCampaign.ownerId);
      const captureRow = await queryOne(
        tx,
        sql`SELECT source_capture FROM fixture_intent
            WHERE reserved_campaign_id = ${ownedCampaign.campaignId} AND kind = 'opening' LIMIT 1`,
      );
      if (captureRow === null) {
        fail('not-found');
      }
      const capture = parseJsonCapture<OpeningSourceCapture>(String(captureRow.source_capture));
      const attachment = capture.attachments.find((entry) => entry.attachmentId === attachmentId);
      if (attachment === undefined) {
        fail('not-found');
      }
      const view = parseKnowledgeView(JSON.parse(campaign.currentView));
      return {
        campaign: ownedCampaign,
        view,
        setId,
        attachmentId,
        releaseId: attachment.releaseId,
        activeOperationId: campaign.activeOperationId,
      } satisfies AttachmentControlBinding;
    },

    async checkBody(tx, scope, body) {
      await lockOperationForScope(tx, scope);
      const row = await queryOne(
        tx,
        sql`SELECT body_digest, canonical_original FROM fixture_body WHERE operation_id = ${scope.operationId}`,
      );
      if (row === null) {
        fail('not-found');
      }
      const storedDigest = String(row.body_digest);
      if (body.digest !== storedDigest) {
        fail('not-found');
      }
      const stored = parseStoredFixtureBodyCanonical(String(row.canonical_original), parseSha256(storedDigest));
      if (stored.bodyId !== body.id) {
        fail('not-found');
      }
      if (
        stored.scope.ownerId !== scope.ownerId ||
        stored.scope.campaignId !== scope.campaignId ||
        stored.scope.operationId !== scope.operationId ||
        stored.scope.missionId !== scope.missionId
      ) {
        fail('not-found');
      }
      const consultations = [];
      for (const evidence of stored.evidence) {
        if ('kind' in evidence) {
          continue;
        }
        const consultationRow = await queryOne(
          tx,
          sql`SELECT consultation_id, scope_canonical, handle_canonical, projection_id,
                     byte_offset, actual_length, slice_sha256, grants_canonical
              FROM fixture_consultation
              WHERE operation_id = ${scope.operationId} AND consultation_id = ${evidence.consultationId}`,
        );
        if (consultationRow === null) {
          fail('not-found');
        }
        const boundScope = parseMissionScope(JSON.parse(String(consultationRow.scope_canonical)));
        if (
          boundScope.ownerId !== scope.ownerId ||
          boundScope.campaignId !== scope.campaignId ||
          boundScope.operationId !== scope.operationId ||
          boundScope.missionId !== scope.missionId
        ) {
          fail('not-found');
        }
        const record = parseConsultationRecord({
          consultationId: consultationRow.consultation_id,
          scope: boundScope,
          handle: parseSourceHandle(JSON.parse(String(consultationRow.handle_canonical))),
          projectionId: consultationRow.projection_id,
          offset: Number(consultationRow.byte_offset),
          actualLength: Number(consultationRow.actual_length),
          sliceSha256: consultationRow.slice_sha256,
          capturedGrantTuples: JSON.parse(String(consultationRow.grants_canonical)).map((grant: unknown) =>
            parseGrantTuple(grant),
          ),
        });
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
        body,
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
      await lockOperationForScope(tx, scope);
      const row = await queryOne(
        tx,
        sql`SELECT result_digest, canonical_original FROM fixture_result WHERE operation_id = ${scope.operationId}`,
      );
      if (row === null) {
        fail('not-found');
      }
      const storedDigest = String(row.result_digest);
      if (result.digest !== storedDigest) {
        fail('not-found');
      }
      const stored = parseStoredFixtureResultCanonical(
        String(row.canonical_original),
        parseSha256(storedDigest),
      );
      if (stored.resultId !== result.id) {
        fail('not-found');
      }
      if (
        stored.scope.ownerId !== scope.ownerId ||
        stored.scope.campaignId !== scope.campaignId ||
        stored.scope.operationId !== scope.operationId ||
        stored.scope.missionId !== scope.missionId
      ) {
        fail('not-found');
      }
      return {
        result,
        body: stored.body,
        seal: stored.seal,
        scope: stored.scope,
        view: stored.view,
        sceneId: stored.sceneId,
        outcome: 'fixture-success',
      };
    },

    async checkHistoricalAdoption(tx, input) {
      const operation = await lockOperationForScope(tx, input.scope);
      const row = await queryOne(
        tx,
        sql`SELECT id, post_view, result_ref, prepared_ref, passage_handle, adoption_refs
            FROM fixture_scene
            WHERE operation_id = ${operation.id}`,
      );
      if (row === null) {
        fail('not-found');
      }
      const storedResult = parseUuid(row.result_ref);
      const storedPrepared = parseUuid(row.prepared_ref);
      if (storedResult !== input.result.id || storedPrepared !== input.prepared.id) {
        fail('not-found');
      }
      const resultRow = await queryOne(
        tx,
        sql`SELECT result_digest FROM fixture_result WHERE operation_id = ${operation.id}`,
      );
      if (resultRow === null || String(resultRow.result_digest) !== input.result.digest) {
        fail('not-found');
      }
      const view = parseKnowledgeView(JSON.parse(String(row.post_view)));
      const passageHandle = parseSourceHandle(JSON.parse(String(row.passage_handle)).handle);
      const passage = parseScopedRevision(JSON.parse(String(row.passage_handle)).passage);
      const receipt = parseAdoptionRef(JSON.parse(String(row.adoption_refs)));
      return {
        scope: input.scope,
        result: input.result,
        prepared: input.prepared,
        sceneId: row.id as UUID,
        view,
        passage,
        passageHandle,
        receipt,
      } satisfies HistoricalAdoptionBinding;
    },
  };
}

/** Missing-row authority: every port method throws LibraryError('not-found') when the scoped row is absent (see fail() and guard checks). */
export const fixtureAuthorityNegative = {
  missingRow: 'not-found' as const,
};