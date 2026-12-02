import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { enqueue } from '@offscreen/outbox/enqueue';
import {
  isUuidV4,
  parseDecision,
  parseRequestTuple,
  projectReceipt,
  requestCanonical,
  requestTuple,
} from '@offscreen/campaign-contracts/narrative-campaign';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Transaction } from '@offscreen/db';
import { BYTE_LIMITS } from '../persistence/columns.js';
import { narrativeCampaign, narrativeOperation } from '../persistence/index.js';
import type { AdmissionDeps, AttemptCode, SubmitOpeningResult } from './admission.js';
import { checkRow } from './bounds.js';
import type { Row } from './bounds.js';
import { captureDecoded, decodeExact, encodeExact } from './codec.js';
import type { Exact } from './codec.js';
import { CampaignAuthorityFailure } from './errors.js';
import { OrderedLockPlan, lockBudget, lockCampaign, lockMounts, lockOwnerPermission } from './locks.js';
import type { PersistStage } from './opening-driver.js';
import type { Actor, Binding, Deadline, OwnerId, Permission } from './ports.js';
import { lookupCampaignById, lookupOperationByClientKey, lookupOperationById, lookupSceneInCampaign } from './rows.js';
import type { OperationRecord } from './rows.js';
import { sqlNowMs, withRead, withWrite } from './transactions.js';
import type { SqlExec } from './transactions.js';
import { parseCapture, parseSetup } from './tuples.js';
import type { Capture, Scope } from './tuples.js';

// Public decision admission (CONSTRUCTION 4 first bullet; PHYSICAL 3-4 "Decision"; FIXTURE 2; PLAYER-SEAM 2).
// ONE managed write: owner permission -> owner-scoped prior key (both kinds, BEFORE any target/head check) -> only for
// a fresh key: write rights, owner-scoped campaign (foreign/absent = concealed not-found) -> campaign lock -> exact head /
// scene / offer / choice, no active operation, base not previously consumed (a terminal-consumed base is never reused)
// -> manifest, setup link to the opening setup bytes, sorted mounts, capture, plan+reserve (all refusals BEFORE any
// mutation) -> budget lock LAST + charge -> operation row (admitted, v1) -> stage persist (FK exists) -> campaign
// active + view version bump -> exactly ONE notice. Every failure after the first mutation throws, rolling back the
// whole transaction (charge, row, stage, active, notice). Unknown COMMIT: one separate primary observation, else
// admission-unknown; never a retry of the write and never a driver. SQL rendering is source-reviewed only (no database).
// Not locked here: custody (no custody evidence exists before the stage is persisted).

export type SubmitDecisionResult = SubmitOpeningResult;
export type DecisionDeps = AdmissionDeps & { readonly persistStage: PersistStage };

const NOTICE_TOPIC = 'narrative.operation.v1';
const refused = (code: AttemptCode): SubmitDecisionResult => ({ status: 'refused', code });
const unavailable = refused('observation-unavailable');
const UNKNOWN: SubmitDecisionResult = { status: 'unknown', code: 'admission-unknown' };

type InsertTx = { insert(table: unknown): { values(row: unknown): Promise<unknown> } };
type Prepared = {
  readonly owner: OwnerId;
  readonly request: Exact;
  readonly clientKey: UUID;
  readonly campaignId: UUID;
  readonly expectedSequence: number;
  readonly sceneId: UUID;
  readonly offerId: UUID;
  readonly choiceId: UUID;
};

const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;

function receiptOf(row: OperationRecord): SubmitDecisionResult {
  const receipt = projectReceipt(row);
  return receipt === null ? unavailable : { status: 'recorded', receipt };
}

function replayOrConflict(prior: OperationRecord, request: Exact): SubmitDecisionResult {
  if (prior.kind !== 'decision' || !sameExact(prior.request, request)) return refused('key-conflict');
  return receiptOf(prior);
}

function mapFailure(error: unknown): SubmitDecisionResult {
  if (error instanceof CampaignAuthorityFailure && error.code === 'over-cap') return refused('capacity');
  return unavailable;
}

export async function submitDecision(
  deps: DecisionDeps,
  actor: Actor,
  command: unknown,
  deadline: Deadline,
): Promise<SubmitDecisionResult> {
  // Synchronous prelude: detach the command and authenticate before any await.
  let prepared: Prepared;
  try {
    const owner = deps.ports.authenticateActor(actor);
    if (owner === null) return refused('not-found');
    let detached: unknown;
    try {
      detached = captureDecoded(command, BYTE_LIMITS.request);
    } catch {
      return refused('invalid-command');
    }
    const decision = parseDecision(detached);
    const tuple = decision === null ? null : requestTuple(decision);
    const canonical = decision === null ? null : requestCanonical(decision);
    if (decision === null || tuple === null || canonical === null || !isUuidV4(decision.clientOperationId)) {
      return refused('invalid-command');
    }
    const request = encodeExact(tuple, parseRequestTuple, BYTE_LIMITS.request);
    if (request.canonical !== canonical) return refused('invalid-command');
    prepared = {
      owner, request: { canonical: request.canonical, sha256: request.sha256 }, clientKey: decision.clientOperationId,
      campaignId: decision.campaignId, expectedSequence: decision.expectedSequence, sceneId: decision.sceneId,
      offerId: decision.offerId, choiceId: decision.choiceId,
    };
  } catch (error) {
    return mapFailure(error);
  }

  const { ports, db } = deps;
  const { owner, request, clientKey } = prepared;
  const newId = deps.newId ?? ((): UUID => randomUUID());
  const now = deps.now ?? sqlNowMs;
  let commitPending = false;

  try {
    return await withWrite(db, 'campaign-authority.decision.admit', deadline, async ({ tx, mint }): Promise<SubmitDecisionResult> => {
      const plan = new OrderedLockPlan('associated'); // permission -> campaign -> (operation) -> mounts -> budget last
      const permission: Permission | null = await lockOwnerPermission(plan, () => ports.lockPermission(tx, owner));
      if (permission === null || permission.ownerId !== owner || !permission.enabled || !permission.readAllowed) {
        return refused('not-found');
      }

      // Prior key (both kinds) BEFORE any target, head, catalogue or grant check; replay mutates and wakes nothing.
      const prior = await lookupOperationByClientKey(tx, owner, clientKey);
      if (prior.status === 'ok') return replayOrConflict(prior.row, request);
      if (prior.status !== 'missing') return unavailable;

      if (!permission.writeAllowed) return refused('not-found');

      // Owner-scoped target; foreign and absent are indistinguishable. Lock only after the scoped read succeeds.
      const visible = await lookupCampaignById(tx, owner, prepared.campaignId);
      if (visible.status !== 'ok') return refused('not-found'); // missing or foreign: concealed
      const locked = await lockCampaign(plan, tx, prepared.campaignId);
      if (locked === null || locked.ownerId !== owner) return refused('not-found');
      const found = await lookupCampaignById(tx, owner, prepared.campaignId);
      if (found.status !== 'ok') return unavailable;
      const campaign = found.row;

      if (campaign.activeOperationId !== null) return refused('not-eligible'); // exactly one winner per head
      if (
        campaign.headSceneId === null || campaign.headSequence === null ||
        campaign.headSequence !== prepared.expectedSequence || campaign.headSceneId !== prepared.sceneId
      ) {
        return refused('not-eligible'); // stale head
      }
      const headScene = await lookupSceneInCampaign(tx, campaign.id, campaign.headSceneId);
      if (headScene.status === 'missing') return refused('not-eligible');
      if (headScene.status !== 'ok') return unavailable;
      const scene = headScene.row;
      if (scene.offerId !== prepared.offerId) return refused('not-eligible');
      const choice = scene.offer.value[3].find((c) => c[0] === prepared.choiceId);
      if (choice === undefined) return refused('not-eligible'); // wrong choice

      // Terminal consumed base: any decision already admitted on this exact base is never reusable.
      const O = narrativeOperation;
      const consumed = await (tx as unknown as SqlExec).execute(
        sql`SELECT 1 AS "x" FROM ${O} WHERE ${sql.identifier(O.campaignId.name)} = ${campaign.id} AND ${sql.identifier(O.baseSceneId.name)} = ${scene.id} AND ${sql.identifier(O.kind.name)} = 'decision' LIMIT 1`,
      );
      if (consumed.rows.length !== 0) return refused('not-eligible');

      const manifest = await ports.assertManifest(tx, owner, clientKey, 'decision');
      if (manifest.status === 'refused') return refused('not-eligible');

      const operationId = newId();
      const missionId = newId();
      const reservedSceneId = newId();
      if (!isUuidV4(operationId) || !isUuidV4(missionId) || !isUuidV4(reservedSceneId)) return unavailable;
      const scope: Scope = [owner, campaign.id, operationId, missionId];

      // Setup must be the ORIGINAL opening setup, bound by exact canonical bytes and digest.
      const opening = await lookupOperationById(tx, owner, campaign.openingOperationId);
      if (opening.status !== 'ok' || opening.row.kind !== 'opening') return unavailable;
      const selection = await ports.selectSetup(tx, actor, request, scope);
      if (selection.status === 'refused') return refused(selection.reason === 'manifest' ? 'not-eligible' : 'not-found');
      const setup = decodeExact(selection.value.setup, parseSetup, BYTE_LIMITS.setup);
      if (!sameExact(setup, opening.row.setup)) return unavailable;
      const grants = setup.value[22];

      const at = new Date(await now(tx));
      const draft: Binding = {
        operation: {
          operationId, ownerId: owner, clientKey, kind: 'decision', disposition: 'admitted', version: 1,
          requestSha: request.sha256, setupSha: setup.sha256, captureSha: null,
        },
        campaign: { campaignId: campaign.id, version: campaign.viewVersion, headSceneId: campaign.headSceneId },
        capture: null, setup, request, permission, originalGrants: grants,
      };
      const mounts = await lockMounts(plan, () => ports.lockMounts(tx, draft));
      if (mounts.disposition !== 'matching') return refused('not-eligible');

      const adoption = scene.adoption.value;
      const capture = encodeExact(
        [
          'narrative.capture.v1', scope, reservedSceneId, request.sha256, setup.sha256, permission.epoch, adoption[5], mounts.mounts,
          ['decision', prepared.expectedSequence, scene.id, scene.offerId, choice[0], adoption[6], choice],
        ] satisfies Capture,
        parseCapture, BYTE_LIMITS.capture,
      );

      const binding: Binding = {
        ...draft, capture,
        operation: { ...draft.operation, captureSha: capture.sha256 },
        campaign: { campaignId: campaign.id, version: 1, headSceneId: campaign.headSceneId },
      };
      const ctx = mint(binding, 'admit', scope, null);

      // Derive the locked plan and reserve the stage BEFORE any mutation so a refusal leaves no trace.
      const planned = await ports.planStage(tx, ctx);
      if (planned.status !== 'ok') return refused('not-eligible');
      const reserved = await ports.reserveStage(tx, ctx, planned.value);
      if (reserved.status !== 'ok') return refused('not-eligible');

      const row: Row = {
        id: operationId, ownerId: owner, clientKey, kind: 'decision', reservedCampaignId: campaign.id, campaignId: campaign.id,
        missionId, reservedSceneId, baseSequence: prepared.expectedSequence, baseSceneId: scene.id, baseOfferId: scene.offerId,
        selectedChoiceId: choice[0], requestCanonical: request.canonical, requestSha: request.sha256,
        setupCanonical: setup.canonical, setupSha: setup.sha256, captureCanonical: capture.canonical, captureSha: capture.sha256,
        permissionEpoch: permission.epoch, phase: 'admitted', obstruction: null, reason: null, version: 1,
        lastMarkCanonical: null, lastMarkSha: null, resultCanonical: null, resultSha: null, publishedSceneId: null,
        publishedSequence: null, createdAt: at, updatedAt: at,
      };
      checkRow('narrative_operation', row);

      // Budget lock LAST; charge BEFORE the stage insert.
      const charged = await lockBudget(plan, () => ports.charge(tx, `${owner}\u0000${clientKey}`, 'decision', setup));
      if (charged.status === 'refused') return refused('capacity');

      // From here every failure throws so the transaction (charge included) rolls back.
      await (tx as unknown as InsertTx).insert(narrativeOperation).values(row);
      const stored = await deps.persistStage(tx, ctx, reserved.value); // operation FK now exists
      if (stored.status !== 'ok') throw new CampaignAuthorityFailure('corrupt-retained');

      const C = narrativeCampaign;
      const active = await (tx as unknown as SqlExec).execute(
        sql`UPDATE ${C} SET ${sql.identifier(C.activeOperationId.name)} = ${operationId}, ${sql.identifier(C.viewVersion.name)} = ${sql.identifier(C.viewVersion.name)} + 1 WHERE ${sql.identifier(C.id.name)} = ${campaign.id} AND ${sql.identifier(C.ownerId.name)} = ${owner} AND ${sql.identifier(C.activeOperationId.name)} IS NULL AND ${sql.identifier(C.viewVersion.name)} = ${campaign.viewVersion} RETURNING ${sql.identifier(C.id.name)}`,
      );
      if (active.rows.length !== 1) throw new CampaignAuthorityFailure('corrupt-retained');

      await enqueue(tx as Transaction, { id: operationId, topic: NOTICE_TOPIC, operationId }); // the ONE notice

      const receipt = projectReceipt({
        clientKey, kind: 'decision', reservedCampaignId: campaign.id, version: 1, phase: 'admitted',
        obstruction: null, reason: null, publishedSceneId: null, publishedSequence: null,
      });
      if (receipt === null) throw new CampaignAuthorityFailure('refused-shape');
      commitPending = true;
      return { status: 'recorded', receipt };
    });
  } catch (error) {
    if (!commitPending) return mapFailure(error);
  }

  // Unknown COMMIT: one fresh primary observation of the exact own key and bytes; never retry, never a driver.
  try {
    return await withRead(db, 'campaign-authority.decision.observe', deadline, async ({ tx }): Promise<SubmitDecisionResult> => {
      const permission = await ports.readPermission(tx, owner);
      if (permission === null || permission.ownerId !== owner || !permission.enabled || !permission.readAllowed) return UNKNOWN;
      const seen = await lookupOperationByClientKey(tx, owner, clientKey);
      if (seen.status !== 'ok') return UNKNOWN;
      const outcome = replayOrConflict(seen.row, request);
      return outcome.status === 'recorded' ? outcome : UNKNOWN;
    });
  } catch {
    return UNKNOWN;
  }
}
