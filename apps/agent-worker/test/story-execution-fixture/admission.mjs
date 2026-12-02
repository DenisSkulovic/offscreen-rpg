// D06 E1 fixture opening/choice admission (test-only; no registry linkage, no ordinary app activation).
// Runs inside a caller-owned managed transaction `tx` (Drizzle NodePgTransaction). It never opens,
// commits or retries a transaction: a thrown error leaves the caller's rollback to erase every row
// and the outbox notice written here.
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { enqueue } from '@offscreen/outbox/enqueue';
import {
  parseCapture,
  DECISION_KEY,
} from '@offscreen/story-execution/contracts';
import { encodeExact } from '@offscreen/story-execution/server';
import { FIXTURE_OUTBOX_TOPIC } from './schema.mjs';

// Fixed finite admission refusals (not the later native CustodyRefusal class; no detail text).
export const ADMISSION_REASONS = Object.freeze([
  'invalid-input',
  'unknown-owner',
  'authority',
  'stale',
  'conflict',
  'consumed',
]);

export class AdmissionRefusal extends Error {
  constructor(reason) {
    if (!ADMISSION_REASONS.includes(reason)) {
      throw new TypeError('unknown admission reason');
    }
    super(reason);
    this.name = 'AdmissionRefusal';
    this.reason = reason;
  }
}

function refuse(reason) {
  throw new AdmissionRefusal(reason);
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

function canonicalCapture(input) {
  try {
    return encodeExact(input, parseCapture);
  } catch {
    return refuse('invalid-input');
  }
}

/**
 * Admit one fixture opening or decision. `input` is the CONTRACT section 2 Capture tuple built by a
 * trusted caller with locally allocated ids (scene/mission/operation reserved once before admission).
 * Lock order: owner -> campaign -> operation. Returns the original admission identity (replay=true
 * on exact original replay).
 */
export async function admit(tx, input) {
  const encoded = canonicalCapture(input);
  const capture = encoded.value;
  const [
    ,
    scope,
    kind,
    baseSequence,
    baseSceneId,
    viewId,
    grantEpoch,
    choiceInput,
  ] = capture;
  const [ownerId, campaignId, operationId, missionId, sceneId] = scope;
  const captureBytes = Buffer.from(encoded.bytes);
  const captureSha = encoded.sha256;

  // 1. Owner lock (must exist; enabled/epoch are frontier checks and come after replay).
  const owners = await selectRows(
    tx,
    sql`SELECT owner_id, enabled, grant_epoch FROM fixture_owner WHERE owner_id = ${ownerId} FOR UPDATE`,
  );
  if (owners.length !== 1) refuse('unknown-owner');
  const owner = owners[0];

  // 2. Campaign lock (may be absent only for a first opening).
  const campaigns = await selectRows(
    tx,
    sql`SELECT campaign_id, owner_id, head_sequence, head_scene_id, view_id, active_operation_id FROM fixture_campaign WHERE campaign_id = ${campaignId} FOR UPDATE`,
  );
  const campaign = campaigns.length === 1 ? campaigns[0] : null;
  if (campaign !== null && campaign.owner_id !== ownerId) refuse('conflict');

  // 3. Original operation by identity, then exact replay BEFORE any frontier/authority check.
  const originals = await selectRows(
    tx,
    sql`SELECT operation_id, campaign_id, mission_id, scene_id, capture_bytes, capture_sha, base_sequence, phase, version FROM fixture_operation WHERE operation_id = ${operationId} FOR UPDATE`,
  );
  if (originals.length === 1) {
    const original = originals[0];
    if (
      campaign === null ||
      original.campaign_id !== campaignId ||
      original.mission_id !== missionId ||
      original.scene_id !== sceneId ||
      original.base_sequence !== baseSequence ||
      original.capture_sha !== captureSha ||
      sha256Hex(original.capture_bytes) !== original.capture_sha ||
      !sameBytes(original.capture_bytes, captureBytes)
    ) {
      refuse('conflict');
    }
    return Object.freeze({
      replay: true,
      ownerId,
      campaignId,
      operationId,
      missionId,
      sceneId,
      captureSha,
      baseSequence,
      phase: original.phase,
      version: original.version,
    });
  }

  // 4. Fresh admission: current authority, then frontier.
  if (owner.enabled !== true || owner.grant_epoch !== grantEpoch)
    refuse('authority');

  // Identity collisions with another operation refuse before any insert (no aborting constraint error).
  const clashes = await selectRows(
    tx,
    sql`SELECT operation_id FROM fixture_operation WHERE mission_id = ${missionId} OR scene_id = ${sceneId} OR (campaign_id = ${campaignId} AND base_sequence = ${baseSequence}) LIMIT 1`,
  );
  if (clashes.length !== 0) refuse(campaign === null ? 'conflict' : 'consumed');
  const sceneClash = await selectRows(
    tx,
    sql`SELECT scene_id FROM fixture_scene WHERE scene_id = ${sceneId} LIMIT 1`,
  );
  if (sceneClash.length !== 0) refuse('conflict');

  if (kind === 'opening') {
    // Fresh campaign only: an existing campaign already has its opening/base frontier.
    if (campaign !== null) refuse('conflict');
    await tx.execute(
      sql`INSERT INTO fixture_campaign (campaign_id, owner_id, head_sequence, head_scene_id, view_id, active_operation_id) VALUES (${campaignId}, ${ownerId}, 0, NULL, ${viewId}, ${operationId})`,
    );
  } else {
    if (campaign === null) refuse('stale');
    if (
      campaign.view_id !== viewId ||
      campaign.head_sequence !== baseSequence ||
      campaign.head_scene_id !== baseSceneId
    ) {
      refuse('stale');
    }
    if (campaign.active_operation_id !== null) refuse('conflict');
    // Wrong/missing/crossed choice refuses before any write or outbox notice.
    if (choiceInput !== DECISION_KEY) refuse('invalid-input');
    const bases = await selectRows(
      tx,
      sql`SELECT scene_id, sequence, choice_key FROM fixture_scene WHERE scene_id = ${baseSceneId} AND campaign_id = ${campaignId}`,
    );
    if (
      bases.length !== 1 ||
      bases[0].sequence !== baseSequence ||
      bases[0].choice_key !== choiceInput
    ) {
      refuse('stale');
    }
    await tx.execute(
      sql`UPDATE fixture_campaign SET active_operation_id = ${operationId} WHERE campaign_id = ${campaignId}`,
    );
  }

  // 5. Operation version 1, paired-null status evidence (phase admitted), stage fence 0, one notice.
  await tx.execute(
    sql`INSERT INTO fixture_operation (operation_id, campaign_id, mission_id, scene_id, capture_bytes, capture_sha, base_sequence, phase, version, status_evidence_bytes, status_evidence_sha, result_sha, publication_bytes) VALUES (${operationId}, ${campaignId}, ${missionId}, ${sceneId}, ${captureBytes}, ${captureSha}, ${baseSequence}, 'admitted', 1, NULL, NULL, NULL, NULL)`,
  );
  const stageId = randomUUID(); // lowercase canonical UUIDv4, generated once; never regenerated on replay
  await tx.execute(
    sql`INSERT INTO fixture_stage (operation_id, stage_id, fence, sealed_body_sha, seal_bytes, seal_sha) VALUES (${operationId}, ${stageId}, 0, NULL, NULL, NULL)`,
  );
  // Same transaction; identity conflict inside enqueue throws and rolls the whole admission back.
  await enqueue(tx, {
    id: operationId,
    topic: FIXTURE_OUTBOX_TOPIC,
    operationId,
  });

  return Object.freeze({
    replay: false,
    ownerId,
    campaignId,
    operationId,
    missionId,
    sceneId,
    captureSha,
    baseSequence,
    phase: 'admitted',
    version: 1,
  });
}
