import { sql } from 'drizzle-orm';
import { enqueue } from '@offscreen/outbox/enqueue';
import { projectReceipt } from '@offscreen/campaign-contracts/narrative-campaign';
import type { OperationReceiptV1, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Database, Transaction } from '@offscreen/db';
import { BYTE_LIMITS, CAMPAIGN_PROFILE } from '../persistence/columns.js';
import { narrativeCampaign, narrativeOperation } from '../persistence/index.js';
import { checkRow } from './bounds.js';
import type { Row } from './bounds.js';
import { encodeExact } from './codec.js';
import { CampaignAuthorityFailure } from './errors.js';
import { OrderedLockPlan, lockMounts, lockOperation, lockOwnerPermission } from './locks.js';
import type {
  Binding, ComponentPorts, Deadline, Origin, OwnerId, Permission, PortResult, PreparedOpening, StageReservation, TxContext,
} from './ports.js';
import { isLegalTransition, lookupOperationById, lookupOperationByClientKey } from './rows.js';
import type { OperationRecord } from './rows.js';
import type { SqlExec } from './transactions.js';
import { sqlNowMs, withRead, withWrite } from './transactions.js';
import { parseCapture } from './tuples.js';
import type { Capture, G, Scope } from './tuples.js';

// Explicit opening driver and final atomic admission (CONSTRUCTION 4 first bullet; FIXTURE 1 steps 2-3; PHYSICAL 4).
// Flow: discoverOpenings (<=4 fixed manifest keys, one RR read) -> driveOpening: authenticate the registered DRIVER
// origin, then TWO distinct managed transactions: (a) preparation (owner permission -> operation; campaign never)
// writing only the exact original preparation through the port; (b) admitOpening: owner permission -> operation ->
// mounts, recheck exact epoch/grants/phase/obstruction, ports.verifyOpening (root install, V), campaign insert
// (null head/active, view 1), operation association + capture + phase admitted + version+1 in ONE conditional UPDATE
// (narrative_operation_association_ck forbids a campaign-associated 'opening-preparing' row, so association and the
// phase CAS cannot be two statements), stage plan/reserve/persist, campaign active, exactly ONE outbox notice.
// Any failure rolls back everything but the separately committed preparation. The campaign lock is never taken; an
// operation seen associated is reconciled by a separate read. The ordinary path never clears an obstruction and
// consumes no recovery permit. SQL rendering and driver behavior are source-reviewed only (no database in this task).

/** Stage persistence is fixture-owned (insertStage) and is not on ComponentPorts: the composition injects it. */
export type PersistStage = (tx: Transaction, ctx: TxContext, reservation: StageReservation) => Promise<PortResult<StageReservation>>;
export type OriginalPreparationObservation =
  | { readonly status: 'absent-operation' }
  | { readonly status: 'no-preparation'; readonly operationId: UUID; readonly associated: boolean }
  | { readonly status: 'prepared'; readonly operationId: UUID; readonly associated: boolean; readonly preparation: PreparedOpening };

export type OpeningDriverDeps = {
  readonly db: Pick<Database, 'transaction'>;
  readonly ports: ComponentPorts;
  readonly persistStage: PersistStage;
  /** Read-only primary observation of the exact original preparation (fixture readOriginalPreparation). */
  readonly readPreparation: (tx: Transaction, ownerId: OwnerId, clientKey: string) => Promise<OriginalPreparationObservation>;
  readonly now?: (tx: Transaction) => Promise<number>;
};

/** Seam implemented by Change 13: consumes the exact authorized one-use opening recovery permit in the SAME tx. */
export type ConsumeRecoveryHook = (tx: Transaction, ctx: TxContext, operation: OperationRecord) => Promise<PortResult<true>>;

/** Recovery-only final authorization fence, run after all writes immediately before the callback returns (throw => rollback). */
export type FinalFence = (tx: Transaction) => Promise<void>;

export type OperationRef = { readonly ownerId: OwnerId; readonly operationId: UUID };
export type DriveRefusal =
  | 'origin' | 'absent' | 'not-opening' | 'obstructed' | 'rights' | 'stale-epoch' | 'grants' | 'preparation' | 'verify' | 'stage' | 'illegal-edge' | 'unavailable';
export type DriveResult =
  | { readonly status: 'admitted'; readonly receipt: OperationReceiptV1 }
  | { readonly status: 'replay'; readonly receipt: OperationReceiptV1 }
  | { readonly status: 'stale' }
  | { readonly status: 'refused'; readonly code: DriveRefusal }
  | { readonly status: 'unknown'; readonly observation: OperationReceiptV1 | null };

export type Discovery = {
  readonly pending: readonly OperationRef[];
  readonly observed: readonly { readonly operationId: UUID; readonly associated: boolean; readonly receipt: OperationReceiptV1 | null }[];
};

const MAX_OPENING_KEYS = 4;
const NOTICE_TOPIC = 'narrative.operation.v1';
const refused = (code: DriveRefusal): DriveResult => ({ status: 'refused', code });

const receiptOf = (r: OperationRecord): OperationReceiptV1 | null =>
  projectReceipt({
    clientKey: r.clientKey, kind: r.kind, reservedCampaignId: r.reservedCampaignId, version: r.version, phase: r.phase,
    obstruction: r.obstruction, reason: r.reason, publishedSceneId: r.publishedSceneId, publishedSequence: r.publishedSequence,
  });

function mapFailure(error: unknown): DriveResult {
  if (error instanceof CampaignAuthorityFailure) return refused('unavailable'); // typed, redacted
  return refused('unavailable');
}

const canRead = (p: Permission | null, owner: OwnerId): p is Permission => p !== null && p.ownerId === owner && p.enabled && p.readAllowed;
const canWrite = (p: Permission | null, owner: OwnerId): p is Permission => canRead(p, owner) && p.writeAllowed;

/* ------------------------------------------------------------------------------------------ discovery */

/** Fixed <=4 manifest keys, owner-scoped, one RR read-only snapshot; never scans other tenants or creates anything. */
export async function discoverOpenings(
  deps: OpeningDriverDeps,
  owner: OwnerId,
  clientKeys: readonly UUID[],
  deadline: Deadline,
): Promise<Discovery> {
  if (clientKeys.length > MAX_OPENING_KEYS || new Set(clientKeys).size !== clientKeys.length) throw new CampaignAuthorityFailure('over-cap');
  return withRead(deps.db, 'campaign-authority.opening.discover', deadline, async ({ tx }): Promise<Discovery> => {
    const pending: OperationRef[] = [];
    const observed: Discovery['observed'][number][] = [];
    if (!canRead(await deps.ports.readPermission(tx, owner), owner)) return { pending, observed };
    for (const key of clientKeys) {
      if ((await deps.ports.assertManifest(tx, owner, key, 'opening')).status !== 'ok') continue;
      const found = await lookupOperationByClientKey(tx, owner, key);
      if (found.status !== 'ok' || found.row.kind !== 'opening') continue;
      const row = found.row;
      if (row.phase === 'opening-preparing' && row.campaignId === null && row.obstruction === null) {
        pending.push({ ownerId: owner, operationId: row.id });
      } else {
        observed.push({ operationId: row.id, associated: row.campaignId !== null, receipt: receiptOf(row) });
      }
    }
    return { pending, observed };
  });
}

/* ------------------------------------------------------------------------------------------ driver */

function bindingOf(row: OperationRecord, permission: Permission, grants: G): Binding {
  return {
    operation: {
      operationId: row.id, ownerId: row.ownerId as OwnerId, clientKey: row.clientKey, kind: row.kind, disposition: row.phase,
      version: row.version, requestSha: row.request.sha256, setupSha: row.setup.sha256, captureSha: row.capture?.sha256 ?? null,
    },
    campaign: null,
    capture: row.capture,
    setup: row.setup,
    request: { canonical: row.request.canonical, sha256: row.request.sha256 },
    permission,
    originalGrants: grants,
  };
}

const scopeOf = (row: OperationRecord): Scope => [row.ownerId, row.reservedCampaignId, row.id, row.missionId];

async function observe(deps: OpeningDriverDeps, ref: OperationRef, deadline: Deadline): Promise<OperationRecord | null> {
  try {
    return await withRead(deps.db, 'campaign-authority.opening.observe', deadline, async ({ tx }) => {
      const found = await lookupOperationById(tx, ref.ownerId, ref.operationId);
      return found.status === 'ok' ? found.row : null;
    });
  } catch {
    return null;
  }
}

/** Explicit invocation on one original operation. Driver origin is authenticated before any SQL. */
export async function driveOpening(
  deps: OpeningDriverDeps,
  driverOrigin: Origin,
  ref: OperationRef,
  deadline: Deadline,
): Promise<DriveResult> {
  const reg = deps.ports.authenticateOrigin(driverOrigin, ref.operationId, 'admit');
  if (reg === null || reg.role !== 'driver' || reg.scope[0] !== ref.ownerId || reg.scope[2] !== ref.operationId) return refused('origin');

  // (a) Preparation transaction: owner permission -> operation; campaign never. Writes only the original prep.
  let commitPending = false;
  let prepared: PreparedOpening | null = null;
  let clientKey: string | null = null;
  try {
    const outcome = await withWrite(deps.db, 'campaign-authority.opening.prepare', deadline, async ({ tx, mint }): Promise<DriveResult | PreparedOpening> => {
      const plan = new OrderedLockPlan('opening');
      const permission = await lockOwnerPermission(plan, () => deps.ports.lockPermission(tx, ref.ownerId));
      if (!canWrite(permission, ref.ownerId)) return refused('rights');
      const locked = await lockOperation(plan, tx, ref.operationId);
      if (locked.status === 'reenter') return { status: 'stale' };
      if (locked.operation === null || locked.operation.ownerId !== ref.ownerId) return refused('absent');
      const found = await lookupOperationById(tx, ref.ownerId, ref.operationId);
      if (found.status !== 'ok') return refused('absent');
      const row = found.row;
      if (row.kind !== 'opening') return refused('not-opening');
      if (row.campaignId !== null || row.phase !== 'opening-preparing') return { status: 'stale' };
      if (row.obstruction !== null) return refused('obstructed'); // ordinary path never resumes or clears an obstruction
      if (row.permissionEpoch !== permission.epoch) return refused('stale-epoch');
      clientKey = row.clientKey;
      const ctx = mint(bindingOf(row, permission, row.setup.value[22]), 'admit', scopeOf(row), null);
      const result = await deps.ports.prepareOriginalOpening(tx, ctx);
      if (result.status !== 'ok') return refused('preparation');
      commitPending = true;
      return result.value;
    });
    if ('status' in outcome) {
      if (outcome.status !== 'stale') return outcome;
      const seen = await observe(deps, ref, deadline); // already associated/admitted by another driver: exact observation only
      return seen !== null && seen.campaignId !== null ? replayOf(seen) : outcome;
    }
    prepared = outcome;
  } catch (error) {
    if (!commitPending) return mapFailure(error);
  }

  if (prepared === null) {
    // Unknown COMMIT of the preparation: fresh primary observation of the exact original prep; never a blind repeat.
    try {
      const seen = await withRead(deps.db, 'campaign-authority.opening.prepare-observe', deadline, async ({ tx }) =>
        clientKey === null ? null : deps.readPreparation(tx, ref.ownerId, clientKey));
      if (seen === null || seen.status !== 'prepared') return { status: 'unknown', observation: null };
      if (seen.associated) return replayOf(await observe(deps, ref, deadline));
      prepared = seen.preparation;
    } catch {
      return { status: 'unknown', observation: null };
    }
  }

  // (b) Separate final admission transaction.
  return admitOpening(deps, ref, prepared, deadline);
}

function replayOf(row: OperationRecord | null): DriveResult {
  if (row === null || row.campaignId === null) return { status: 'unknown', observation: null };
  const receipt = receiptOf(row);
  return receipt === null ? refused('unavailable') : { status: 'replay', receipt };
}

/* ------------------------------------------------------------------------------------------ admission */

/** Ordinary final admission: obstruction must be null, no recovery permit exists or is consumed. */
export function admitOpening(deps: OpeningDriverDeps, ref: OperationRef, prepared: PreparedOpening, deadline: Deadline): Promise<DriveResult> {
  return admitCore(deps, ref, prepared, deadline, null, null);
}

/**
 * Private recovery-final-admit entrypoint for Change 13 (never reachable from driveOpening; no boolean flag). The
 * hook consumes the exact one-use permit in the same transaction. Until Change 13 widens the phase edges, an
 * obstructed row still fails isLegalTransition and the whole transaction refuses ('illegal-edge').
 */
export function recoveryFinalAdmit(
  deps: OpeningDriverDeps, ref: OperationRef, prepared: PreparedOpening, deadline: Deadline, consumeRecoveryHook: ConsumeRecoveryHook,
  finalFence?: FinalFence,
): Promise<DriveResult> {
  return admitCore(deps, ref, prepared, deadline, consumeRecoveryHook, finalFence ?? null);
}

type Mut<T> = { -readonly [K in keyof T]: T[K] };
type Cell = Omit<Mut<Binding>, 'operation'> & { operation: Mut<Binding['operation']> };

async function admitCore(
  deps: OpeningDriverDeps, ref: OperationRef, prepared: PreparedOpening, deadline: Deadline, hook: ConsumeRecoveryHook | null, fence: FinalFence | null,
): Promise<DriveResult> {
  const { ports, db } = deps;
  const now = deps.now ?? sqlNowMs;
  let commitPending = false;
  let reenter = false;
  let value: DriveResult;
  try {
    value = await withWrite(db, 'campaign-authority.opening.admit', deadline, async ({ tx, mint }): Promise<DriveResult> => {
      const plan = new OrderedLockPlan('associated'); // permission -> operation -> mounts; the campaign is never locked
      const permission = await lockOwnerPermission(plan, () => ports.lockPermission(tx, ref.ownerId));
      if (!canWrite(permission, ref.ownerId)) return refused('rights');
      const locked = await lockOperation(plan, tx, ref.operationId);
      if (locked.status === 'reenter' || locked.operation === null || locked.operation.ownerId !== ref.ownerId) {
        reenter = true; // associated (or absent): stop here, reconcile by a separate read; never lock the campaign now
        return { status: 'stale' };
      }
      if (locked.operation.campaignId !== null) { reenter = true; return { status: 'stale' }; }
      const found = await lookupOperationById(tx, ref.ownerId, ref.operationId);
      if (found.status !== 'ok') return refused('absent');
      const row = found.row;
      if (row.kind !== 'opening') return refused('not-opening');
      if (row.campaignId !== null || row.phase !== 'opening-preparing' || row.capture !== null) { reenter = true; return { status: 'stale' }; }
      if (hook === null && row.obstruction !== null) return refused('obstructed');

      // Exact retained setup, epoch and grants against the current permission (ABA => refuse; prep stays).
      const setup = row.setup.value;
      const grants = setup[22];
      const scope = scopeOf(row);
      if (setup[3] !== row.permissionEpoch || permission.epoch !== row.permissionEpoch || setup[1].some((v, i) => v !== scope[i])) return refused('stale-epoch');
      const cell = bindingOf(row, permission, grants) as Cell;
      const mounts = await lockMounts(plan, () => ports.lockMounts(tx, cell));
      if (mounts.disposition !== 'matching' || JSON.stringify(mounts.mounts) !== JSON.stringify(grants)) return refused('grants');

      const ctx = mint(cell, 'admit', scope, null);
      if (hook !== null) {
        const consumed = await hook(tx, ctx, row);
        if (consumed.status !== 'ok') return refused('rights');
      }
      const verified = await ports.verifyOpening(tx, ctx, prepared);
      if (verified.status !== 'ok') return refused(verified.status === 'absent' || verified.status === 'mismatch' ? 'preparation' : 'verify');

      const capture = encodeExact(
        ['narrative.capture.v1', scope, row.reservedSceneId, row.request.sha256, row.setup.sha256, row.permissionEpoch, verified.value, grants, ['opening', 0]] satisfies Capture,
        parseCapture, BYTE_LIMITS.capture,
      );
      const at = new Date(await now(tx));
      const campaign: Row = {
        id: row.reservedCampaignId, ownerId: row.ownerId, openingOperationId: row.id, profile: CAMPAIGN_PROFILE,
        headSceneId: null, headSequence: null, activeOperationId: null, viewVersion: 1, createdAt: at,
      };
      checkRow('narrative_campaign', campaign, 1024);
      await (tx as unknown as { insert(t: unknown): { values(r: unknown): Promise<unknown> } }).insert(narrativeCampaign).values(campaign);

      // Association + capture + phase + version in one conditional UPDATE (association_ck; exact version CAS, once).
      const to = { phase: 'admitted' as const, obstruction: null, reason: null };
      if (!isLegalTransition({ phase: row.phase, obstruction: row.obstruction, reason: row.reason }, to)) return refused('illegal-edge');
      const O = narrativeOperation;
      const upd = await (tx as unknown as SqlExec).execute(sql`UPDATE ${O} SET ${sql.identifier(O.campaignId.name)} = ${row.reservedCampaignId}, ${sql.identifier(O.captureCanonical.name)} = ${capture.canonical}, ${sql.identifier(O.captureSha.name)} = ${capture.sha256}, ${sql.identifier(O.phase.name)} = 'admitted', ${sql.identifier(O.obstruction.name)} = NULL, ${sql.identifier(O.reason.name)} = NULL, ${sql.identifier(O.version.name)} = ${sql.identifier(O.version.name)} + 1, ${sql.identifier(O.updatedAt.name)} = ${at} WHERE ${sql.identifier(O.id.name)} = ${row.id} AND ${sql.identifier(O.ownerId.name)} = ${row.ownerId} AND ${sql.identifier(O.version.name)} = ${row.version} AND ${sql.identifier(O.phase.name)} = 'opening-preparing' AND ${sql.identifier(O.campaignId.name)} IS NULL AND ${sql.identifier(O.captureSha.name)} IS NULL AND ${sql.identifier(O.obstruction.name)} IS NOT DISTINCT FROM ${row.obstruction} RETURNING ${sql.identifier(O.id.name)}`);
      if (upd.rows.length !== 1) return fail1();
      cell.capture = capture;
      cell.campaign = { campaignId: row.reservedCampaignId, version: 1, headSceneId: null };
      cell.operation.captureSha = capture.sha256;
      cell.operation.disposition = 'admitted';
      cell.operation.version = row.version + 1;

      // Stage only after the operation FK/association exists.
      const plannedStage = await ports.planStage(tx, ctx);
      if (plannedStage.status !== 'ok') return refused('stage');
      const reserved = await ports.reserveStage(tx, ctx, plannedStage.value);
      if (reserved.status !== 'ok') return refused('stage');
      const stored = await deps.persistStage(tx, ctx, reserved.value);
      if (stored.status !== 'ok') return refused('stage');

      const active = await (tx as unknown as SqlExec).execute(sql`UPDATE ${narrativeCampaign} SET ${sql.identifier(narrativeCampaign.activeOperationId.name)} = ${row.id} WHERE ${sql.identifier(narrativeCampaign.id.name)} = ${row.reservedCampaignId} AND ${sql.identifier(narrativeCampaign.ownerId.name)} = ${row.ownerId} AND ${sql.identifier(narrativeCampaign.activeOperationId.name)} IS NULL AND ${sql.identifier(narrativeCampaign.viewVersion.name)} = 1 RETURNING ${sql.identifier(narrativeCampaign.id.name)}`);
      if (active.rows.length !== 1) return fail1();

      await enqueue(tx, { id: row.id, topic: NOTICE_TOPIC, operationId: row.id }); // the ONE notice, same tx

      const receipt = receiptOf({ ...row, version: row.version + 1, phase: 'admitted', obstruction: null, reason: null });
      if (receipt === null) return fail1(); // rolls everything back
      if (fence !== null) await fence(tx);
      commitPending = true;
      return { status: 'admitted', receipt };
    });
  } catch (error) {
    if (!commitPending) return mapFailure(error);
    value = { status: 'unknown', observation: null };
  }

  if (reenter) return replayOf(await observe(deps, ref, deadline));
  if (value.status !== 'unknown') return value;
  // Unknown COMMIT: one fresh primary observation of the original operation; never a blind retry or another wake.
  const seen = await observe(deps, ref, deadline);
  return { status: 'unknown', observation: seen === null ? null : receiptOf(seen) };
}

function fail1(): never {
  throw new CampaignAuthorityFailure('corrupt-retained');
}
