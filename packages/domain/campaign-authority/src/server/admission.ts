import { randomUUID } from 'node:crypto';
import {
  isUuidV4,
  parseOpening,
  parseRequestTuple,
  projectReceipt,
  requestCanonical,
  requestTuple,
} from '@offscreen/campaign-contracts/narrative-campaign';
import type { OperationReceiptV1, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Database, Transaction } from '@offscreen/db';
import { BYTE_LIMITS } from '../persistence/columns.js';
import { narrativeOperation } from '../persistence/index.js';
import { checkRow } from './bounds.js';
import type { Row } from './bounds.js';
import { captureDecoded, decodeExact, encodeExact } from './codec.js';
import type { Exact } from './codec.js';
import { CampaignAuthorityFailure } from './errors.js';
import { OrderedLockPlan, lockBudget, lockOwnerPermission } from './locks.js';
import type { Actor, ComponentPorts, Deadline, OwnerId, Permission } from './ports.js';
import { lookupOperationByClientKey } from './rows.js';
import type { OperationRecord } from './rows.js';
import { sqlNowMs, withRead, withWrite } from './transactions.js';
import { parseSetup } from './tuples.js';
import type { Scope } from './tuples.js';

// Public opening reservation (CONSTRUCTION 4 first bullet; PHYSICAL 4 "Reserve opening"; PLAYER-SEAM 2).
// Writes ONLY one unassociated 'opening-preparing' version-1 operation row: no capture, campaign, stage, notice,
// outbox row or wake, and it never calls the driver or any preparation port. SQL rendering and driver behavior are
// source-reviewed only (no database in this task).
//
// Refusal precedence: authenticate/validate -> current positive read permission (concealed not-found) ->
// owner-scoped prior key lookup (both kinds) -> only for a fresh key: write permission, selectSetup, assertManifest,
// allocation, charge (budget lock last), insert. A changed or cross-kind prior is key-conflict without probing any
// target; a corrupt retained pair is observation-unavailable, never conflict. An unknown COMMIT is reconciled by one
// separate primary read; an absent or unobservable row is admission-unknown, never permission to mint a new key.

export type AttemptCode =
  | 'invalid-command'
  | 'not-found'
  | 'key-conflict'
  | 'not-eligible'
  | 'capacity'
  | 'observation-unavailable';

export type SubmitOpeningResult =
  | { readonly status: 'recorded'; readonly receipt: OperationReceiptV1 }
  | { readonly status: 'refused'; readonly code: AttemptCode }
  | { readonly status: 'unknown'; readonly code: 'admission-unknown' };

export type AdmissionDeps = {
  readonly db: Pick<Database, 'transaction'>;
  readonly ports: ComponentPorts;
  /** Optional injected sources (tests/trusted composition); defaults are crypto UUIDv4 and the primary SQL clock. */
  readonly newId?: () => UUID;
  readonly now?: (tx: Transaction) => Promise<number>;
};

const refused = (code: AttemptCode): SubmitOpeningResult => ({ status: 'refused', code });
const unavailable = refused('observation-unavailable');
const UNKNOWN: SubmitOpeningResult = { status: 'unknown', code: 'admission-unknown' };

type InsertTx = { insert(table: unknown): { values(row: unknown): Promise<unknown> } };

type Prepared = { readonly owner: OwnerId; readonly request: Exact; readonly clientKey: UUID };

const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;

function receiptOf(row: OperationRecord): SubmitOpeningResult {
  const receipt = projectReceipt(row);
  return receipt === null ? unavailable : { status: 'recorded', receipt };
}

/** Exact prior for the same key: identical canonical AND digest of an opening, else key-conflict (never a probe). */
function replayOrConflict(prior: OperationRecord, request: Exact): SubmitOpeningResult {
  if (prior.kind !== 'opening' || !sameExact(prior.request, request)) return refused('key-conflict');
  return receiptOf(prior);
}

function mapFailure(error: unknown): SubmitOpeningResult {
  if (error instanceof CampaignAuthorityFailure && error.code === 'over-cap') return refused('capacity');
  return unavailable; // corrupt-retained, deadline, shape, driver: typed and redacted, no raw text
}

export async function submitOpening(
  deps: AdmissionDeps,
  actor: Actor,
  command: unknown,
  deadline: Deadline,
): Promise<SubmitOpeningResult> {
  // Synchronous prelude: nothing below may run after an await before the detached copy and identity exist.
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
    const opening = parseOpening(detached);
    const tuple = opening === null ? null : requestTuple(opening);
    const canonical = opening === null ? null : requestCanonical(opening);
    if (opening === null || tuple === null || canonical === null || !isUuidV4(opening.clientOperationId)) {
      return refused('invalid-command');
    }
    const request = encodeExact(tuple, parseRequestTuple, BYTE_LIMITS.request);
    if (request.canonical !== canonical) return refused('invalid-command');
    prepared = { owner, request: { canonical: request.canonical, sha256: request.sha256 }, clientKey: opening.clientOperationId };
  } catch (error) {
    return mapFailure(error);
  }

  const { ports, db } = deps;
  const { owner, request, clientKey } = prepared;
  const newId = deps.newId ?? ((): UUID => randomUUID());
  const now = deps.now ?? sqlNowMs;
  let commitPending = false;

  try {
    return await withWrite(db, 'campaign-authority.opening.reserve', deadline, async ({ tx }): Promise<SubmitOpeningResult> => {
      const plan = new OrderedLockPlan('opening');
      const permission: Permission | null = await lockOwnerPermission(plan, () => ports.lockPermission(tx, owner));
      if (permission === null || permission.ownerId !== owner || !permission.enabled || !permission.readAllowed) {
        return refused('not-found');
      }

      // Prior key (both kinds) BEFORE any freshness, target, catalogue or grant selection.
      const prior = await lookupOperationByClientKey(tx, owner, clientKey);
      if (prior.status === 'ok') return replayOrConflict(prior.row, request);
      if (prior.status !== 'missing') return unavailable;

      if (!permission.writeAllowed) return refused('not-found');

      const operationId = newId();
      const reservedCampaignId = newId();
      const missionId = newId();
      const scope: Scope = [owner, reservedCampaignId, operationId, missionId];
      if (!isUuidV4(operationId) || !isUuidV4(reservedCampaignId) || !isUuidV4(missionId)) return unavailable;

      const selection = await ports.selectSetup(tx, actor, request, scope);
      if (selection.status === 'refused') return refused(selection.reason === 'manifest' ? 'not-eligible' : 'not-found');
      const setup = decodeExact(selection.value.setup, parseSetup, BYTE_LIMITS.setup);
      const tuple = setup.value;
      const reservedSceneId = tuple[2];
      if (
        tuple[1].length !== 4 || tuple[1].some((v, i) => v !== scope[i]) ||
        tuple[3] !== permission.epoch || !isUuidV4(reservedSceneId)
      ) {
        return unavailable;
      }

      const manifest = await ports.assertManifest(tx, owner, clientKey, 'opening');
      if (manifest.status === 'refused') return refused('not-eligible');

      // Whole-row cap before any charge or insert.
      const at = new Date(await now(tx));
      const row: Row = {
        id: operationId, ownerId: owner, clientKey, kind: 'opening', reservedCampaignId, campaignId: null, missionId,
        reservedSceneId, baseSequence: 0, baseSceneId: null, baseOfferId: null, selectedChoiceId: null,
        requestCanonical: request.canonical, requestSha: request.sha256, setupCanonical: setup.canonical, setupSha: setup.sha256,
        captureCanonical: null, captureSha: null, permissionEpoch: permission.epoch, phase: 'opening-preparing',
        obstruction: null, reason: null, version: 1, lastMarkCanonical: null, lastMarkSha: null, resultCanonical: null,
        resultSha: null, publishedSceneId: null, publishedSequence: null, createdAt: at, updatedAt: at,
      };
      checkRow('narrative_operation', row);

      // Budget lock LAST, then insert.
      const charged = await lockBudget(plan, () => ports.charge(tx, `${owner}\u0000${clientKey}`, 'opening', setup));
      if (charged.status === 'refused') return refused('capacity');

      await (tx as unknown as InsertTx).insert(narrativeOperation).values(row);
      const receipt = projectReceipt({
        clientKey, kind: 'opening', reservedCampaignId, version: 1, phase: 'opening-preparing',
        obstruction: null, reason: null, publishedSceneId: null, publishedSequence: null,
      });
      if (receipt === null) throw new CampaignAuthorityFailure('refused-shape'); // rolls the insert back
      commitPending = true; // from here a throw out of withWrite means COMMIT may or may not have happened
      return { status: 'recorded', receipt };
    });
  } catch (error) {
    if (!commitPending) return mapFailure(error);
  }

  // Unknown COMMIT: one fresh primary observation; exact own original key and bytes only. Never retry the write,
  // never call the driver, never treat absence as permission to mint a new key.
  try {
    return await withRead(db, 'campaign-authority.opening.observe', deadline, async ({ tx }): Promise<SubmitOpeningResult> => {
      const permission = await ports.readPermission(tx, owner);
      if (permission === null || permission.ownerId !== owner || !permission.enabled || !permission.readAllowed) return UNKNOWN;
      const found = await lookupOperationByClientKey(tx, owner, clientKey);
      if (found.status !== 'ok') return UNKNOWN;
      const outcome = replayOrConflict(found.row, request);
      return outcome.status === 'recorded' ? outcome : UNKNOWN;
    });
  } catch {
    return UNKNOWN;
  }
}
