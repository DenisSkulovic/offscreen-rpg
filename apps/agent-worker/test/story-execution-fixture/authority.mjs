// D06 E1 fixture authority (test-only; no registry linkage, no ordinary app activation).
// 06 T01: owner/campaign/operation locks, immutable capture validation, exact active predicate,
// separate publication disclosure predicate, and monotonic status `mark` (CONTRACT section 3).
// 06 T02: effect reserve/settle/read and seal are composed from owner-effects.mjs; 06 T03: publish/readPublished from owner-publication.mjs.
// Every method runs inside the caller-owned managed transaction `tx`; it never opens one.
import { Buffer } from 'node:buffer';
import { TextDecoder } from 'node:util';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  parseCapture,
  isLocalId,
  isNativeRunId,
  isSha256,
} from '@offscreen/story-execution/contracts';
import {
  CustodyRefusal,
  REASONS,
  decodeExact,
} from '@offscreen/story-execution/server';
import { createEffectMethods } from './owner-effects.mjs';
import { createOwnerPublication } from './owner-publication.mjs';

const MAX_VERSION = 2147483647;
const MARK_TAG = 'story-execution.fixture-owner-mark.v1';
const MAX_EVIDENCE_BYTES = 1024;

const ACTIONS = Object.freeze([
  'initialize',
  'reserve-start',
  'bind',
  'gate',
  'prepare',
  'reserve-invocation',
  'settle-invocation',
  'freeze-delivery',
  'body',
  'seal',
  'result',
  'publish',
  'publication-receipt',
  'observe',
  'quarantine',
]);
const KINDS = Object.freeze([
  'bound',
  'parked',
  'held',
  'uncertain',
  'rejected',
]);
const KIND_PHASE = Object.freeze({
  bound: 'running',
  parked: 'held',
  held: 'held',
  uncertain: 'uncertain',
  rejected: 'rejected',
});

function refuse(reason) {
  throw new CustodyRefusal(reason);
}

function rowsOf(result) {
  if (Array.isArray(result)) return result;
  if (
    result !== null &&
    typeof result === 'object' &&
    Array.isArray(result.rows)
  ) {
    return result.rows;
  }
  throw new TypeError('unexpected query result shape');
}

async function selectRows(tx, query) {
  return rowsOf(await tx.execute(query));
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function sameBytes(a, b) {
  return Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
}

function scopeTuple(scope) {
  return [
    scope.ownerId,
    scope.campaignId,
    scope.operationId,
    scope.missionId,
    scope.reservedSceneId,
  ];
}

function sameScope(a, b) {
  const x = scopeTuple(a);
  const y = scopeTuple(b);
  return x.every((v, i) => v === y[i]);
}

/** Canonical owner mark tuple bytes; fixed private encoder, exact compact UTF-8 JSON. */
function encodeMark(scope, captureSha, kind, detail) {
  const bytes = Buffer.from(
    JSON.stringify([MARK_TAG, scopeTuple(scope), captureSha, kind, detail]),
    'utf8',
  );
  return { bytes, sha256: sha256Hex(bytes) };
}

/** Fixed private tuple parser for a stored mark; null on any deviation (no new public codec). */
function parseStoredMark(bytes, sha) {
  if (
    bytes === null ||
    sha === null ||
    bytes.length === 0 ||
    bytes.length > MAX_EVIDENCE_BYTES ||
    sha256Hex(bytes) !== sha
  ) {
    return null;
  }
  let tuple;
  try {
    tuple = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (!Array.isArray(tuple) || tuple.length !== 5 || tuple[0] !== MARK_TAG) {
    return null;
  }
  const [, s, captureSha, kind, detail] = tuple;
  if (!Array.isArray(s) || s.length !== 5 || !KINDS.includes(kind)) return null;
  if (!isSha256(captureSha) || typeof detail !== 'string') return null;
  const ok =
    kind === 'bound' ? isNativeRunId(detail) : REASONS.includes(detail);
  if (!ok) return null;
  if (
    !sameBytes(
      encodeMark(
        {
          ownerId: s[0],
          campaignId: s[1],
          operationId: s[2],
          missionId: s[3],
          reservedSceneId: s[4],
        },
        captureSha,
        kind,
        detail,
      ).bytes,
      bytes,
    )
  ) {
    return null;
  }
  return { scope: s, captureSha, kind, detail };
}

/**
 * Lock owner -> campaign -> operation (the operation id selects owner/campaign by an unlocked
 * locator read; identity is re-read after the locks). Returns null only for unknown/corrupt scope.
 */
async function lockScope(tx, operationId) {
  if (!isLocalId(operationId)) refuse('invalid-input');
  const locators = await selectRows(
    tx,
    sql`SELECT o.campaign_id AS campaign_id, c.owner_id AS owner_id FROM fixture_operation o JOIN fixture_campaign c ON c.campaign_id = o.campaign_id WHERE o.operation_id = ${operationId}`,
  );
  if (locators.length !== 1) return null;
  const { campaign_id: campaignId, owner_id: ownerId } = locators[0];

  const owners = await selectRows(
    tx,
    sql`SELECT owner_id, enabled, grant_epoch FROM fixture_owner WHERE owner_id = ${ownerId} FOR UPDATE`,
  );
  if (owners.length !== 1) return null;
  const campaigns = await selectRows(
    tx,
    sql`SELECT campaign_id, owner_id, head_sequence, head_scene_id, view_id, active_operation_id FROM fixture_campaign WHERE campaign_id = ${campaignId} FOR UPDATE`,
  );
  if (campaigns.length !== 1 || campaigns[0].owner_id !== ownerId) return null;
  const operations = await selectRows(
    tx,
    sql`SELECT operation_id, campaign_id, mission_id, scene_id, capture_bytes, capture_sha, base_sequence, phase, version, status_evidence_bytes, status_evidence_sha, result_sha, publication_bytes FROM fixture_operation WHERE operation_id = ${operationId} FOR UPDATE`,
  );
  if (operations.length !== 1 || operations[0].campaign_id !== campaignId) {
    return null;
  }
  const owner = owners[0];
  const campaign = campaigns[0];
  const op = operations[0];

  // Immutable capture: bytes and digest, strict canonical tuple, scope and rows agree.
  const captureBytes = Buffer.from(op.capture_bytes);
  if (sha256Hex(captureBytes) !== op.capture_sha) return null;
  let tuple;
  try {
    tuple = decodeExact(
      { bytes: new Uint8Array(captureBytes), sha256: op.capture_sha },
      parseCapture,
    );
  } catch {
    return null;
  }
  const [, scopeArr, , baseSequence, baseSceneId, viewId, grantEpoch] = tuple;
  const [tOwner, tCampaign, tOperation, tMission, tScene] = scopeArr;
  if (
    tOwner !== ownerId ||
    tCampaign !== campaignId ||
    tOperation !== operationId ||
    tMission !== op.mission_id ||
    tScene !== op.scene_id ||
    baseSequence !== op.base_sequence
  ) {
    return null;
  }

  const scope = Object.freeze({
    ownerId,
    campaignId,
    operationId,
    missionId: tMission,
    reservedSceneId: tScene,
  });
  // Exact active predicate (separate from publication disclosure): current owner, ownership,
  // epoch, view, frontier and active operation.
  const active =
    owner.enabled === true &&
    owner.grant_epoch === grantEpoch &&
    campaign.view_id === viewId &&
    campaign.head_sequence === baseSequence &&
    campaign.head_scene_id === baseSceneId &&
    campaign.active_operation_id === operationId;
  const binding = Object.freeze({
    scope,
    capture: Object.freeze({
      bytes: new Uint8Array(captureBytes),
      sha256: op.capture_sha,
    }),
    baseSequence,
    baseSceneId,
    viewId,
    grantEpoch,
    phase: op.phase,
    version: op.version,
    active,
  });
  return { binding, owner, campaign, op, grantEpoch, tuple };
}

function bindingMatches(binding, locked) {
  return (
    binding !== null &&
    typeof binding === 'object' &&
    binding.scope !== null &&
    typeof binding.scope === 'object' &&
    sameScope(binding.scope, locked.binding.scope) &&
    binding.capture !== null &&
    typeof binding.capture === 'object' &&
    binding.capture.sha256 === locked.binding.capture.sha256 &&
    sameBytes(binding.capture.bytes, locked.binding.capture.bytes)
  );
}

function validateEvidence(evidence) {
  if (
    evidence === null ||
    typeof evidence !== 'object' ||
    evidence.scope === null ||
    typeof evidence.scope !== 'object' ||
    !isSha256(evidence.captureSha) ||
    !KINDS.includes(evidence.kind)
  ) {
    refuse('invalid-input');
  }
  const { scope } = evidence;
  if (
    typeof scope.ownerId !== 'string' ||
    !isLocalId(scope.campaignId) ||
    !isLocalId(scope.operationId) ||
    !isLocalId(scope.missionId) ||
    !isLocalId(scope.reservedSceneId)
  ) {
    refuse('invalid-input');
  }
  if (evidence.kind === 'bound') {
    if (!isNativeRunId(evidence.runId)) refuse('invalid-input');
    return evidence.runId;
  }
  if (!REASONS.includes(evidence.reason)) refuse('invalid-input');
  return evidence.reason;
}

/** Legal edges of the CONTRACT section 3 matrix; returns the target phase or null. */
function legalEdge(phase, kind, detail) {
  switch (phase) {
    case 'admitted':
      if (kind === 'bound') return 'running';
      if (kind === 'parked') return 'held';
      return null;
    case 'running':
      if (kind === 'held') return 'held';
      if (kind === 'uncertain') return 'uncertain';
      if (kind === 'rejected') return 'rejected';
      return null;
    case 'held':
      if (
        kind === 'uncertain' &&
        (detail === 'effect-unsettled' || detail === 'custody-conflict')
      ) {
        return 'uncertain';
      }
      return null;
    default:
      return null; // uncertain has no further mark edge; published/rejected are absorbing
  }
}

/**
 * Create the fixture authority port. `afterSceneInsert` is the fixture-only hook required by
 * CONSTRUCTION 5.2 (consumed by owner-publication.mjs, 06 T03); it must be a function.
 */
export function createFixtureAuthority({ afterSceneInsert } = {}) {
  if (typeof afterSceneInsert !== 'function') {
    throw new TypeError('afterSceneInsert hook is required');
  }

  async function lock(tx, operationId, action) {
    if (!ACTIONS.includes(action)) refuse('invalid-input');
    const locked = await lockScope(tx, operationId);
    return locked === null ? null : locked.binding;
  }

  async function checkPublicationDisclosure(tx, binding) {
    if (binding === null || typeof binding !== 'object') return false;
    const locked = await lockScope(tx, binding.scope?.operationId);
    if (locked === null || !bindingMatches(binding, locked)) return false;
    // Owner exists and is enabled, exact captured owner owns campaign and operation (lockScope),
    // and the current grant epoch equals the captured epoch. Frontier/view/liveness not required.
    return (
      locked.owner.enabled === true &&
      locked.owner.grant_epoch === locked.grantEpoch &&
      binding.grantEpoch === locked.grantEpoch
    );
  }

  async function mark(tx, binding, evidence) {
    const detail = validateEvidence(evidence);
    const locked = await lockScope(tx, binding?.scope?.operationId);
    if (locked === null) refuse('missing');
    if (!bindingMatches(binding, locked)) refuse('conflict');
    const { op } = locked;
    if (
      !sameScope(evidence.scope, locked.binding.scope) ||
      evidence.captureSha !== locked.binding.capture.sha256
    ) {
      refuse('conflict');
    }

    const next = encodeMark(
      locked.binding.scope,
      locked.binding.capture.sha256,
      evidence.kind,
      detail,
    );

    // 1. Current stored evidence first: exact replay returns the unchanged current binding.
    const hasStored =
      op.status_evidence_bytes !== null && op.status_evidence_sha !== null;
    if (hasStored) {
      const storedBytes = Buffer.from(op.status_evidence_bytes);
      const stored = parseStoredMark(storedBytes, op.status_evidence_sha);
      if (
        stored === null ||
        !sameScope(
          {
            ownerId: stored.scope[0],
            campaignId: stored.scope[1],
            operationId: stored.scope[2],
            missionId: stored.scope[3],
            reservedSceneId: stored.scope[4],
          },
          locked.binding.scope,
        ) ||
        stored.captureSha !== locked.binding.capture.sha256
      ) {
        refuse('custody-conflict');
      }
      if (sameBytes(storedBytes, next.bytes)) return locked.binding;
    } else if (op.phase !== 'admitted') {
      refuse('custody-conflict');
    }

    // 2. Absorbing phases: no new mark, no reactivation, no receipt/status change.
    const phase = op.phase;
    if (phase === 'published' || phase === 'rejected') refuse('conflict');
    // 3. Same phase with different tag/run/reason is conflict, never replay or version increment.
    if (KIND_PHASE[evidence.kind] === phase) refuse('conflict');
    // 4. Legal edge, then (for a fresh bind) the current exact active predicate.
    const target = legalEdge(phase, evidence.kind, detail);
    if (target === null) refuse('conflict');
    if (evidence.kind === 'bound' && !locked.binding.active) {
      refuse('authority-revoked');
    }
    // 5. Version CAS; overflow fails before mutation.
    if (binding.version !== op.version) refuse('stale');
    if (op.version >= MAX_VERSION) refuse('conflict');

    const updated = await selectRows(
      tx,
      sql`UPDATE fixture_operation SET phase = ${target}, version = version + 1, status_evidence_bytes = ${next.bytes}, status_evidence_sha = ${next.sha256} WHERE operation_id = ${op.operation_id} AND version = ${op.version} AND phase = ${phase} RETURNING phase, version`,
    );
    if (updated.length !== 1) refuse('stale');
    return Object.freeze({
      ...locked.binding,
      phase: updated[0].phase,
      version: updated[0].version,
    });
  }

  const effects = createEffectMethods({ lockScope, bindingMatches });

  const publication = createOwnerPublication({
    afterSceneInsert,
    lockScope,
    bindingMatches,
  });

  return Object.freeze({
    lock,
    mark,
    checkPublicationDisclosure,
    ...effects,
    publish: publication.publish,
    readPublished: publication.readPublished,
  });
}
