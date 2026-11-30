// D06 E1 fixture owner publication (test-only; no registry linkage, no ordinary app activation).
// 06 T03: authoritative publish and historical readPublished (CONTRACT section 3 ordering).
// Called by authority.mjs with its locked-scope helpers; every method runs inside the caller-owned
// managed transaction `tx`. Lock order: owner/campaign/operation (lockScope), then effects by
// ascending ordinal, then stage. Never touches D06 invocation/execution rows or locks and never
// performs wait/IO other than SQL on `tx`.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  PUBLISHED_TAG,
  parseBody,
  parsePublication,
  parseResult,
  parseSeal,
  isSha256,
} from '@offscreen/story-execution/contracts';
import {
  CustodyRefusal,
  decodeExact,
  encodeExact,
} from '@offscreen/story-execution/server';

const MAX_VERSION = 2147483647;
const CHOICE_KEY = 'continue.v1';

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

/** Decode a caller-supplied ExactBytes pair through a fixed parser; malformed is invalid-input. */
function decode(pair, parser) {
  if (
    pair === null ||
    typeof pair !== 'object' ||
    !(pair.bytes instanceof Uint8Array) ||
    !isSha256(pair.sha256) ||
    sha256Hex(pair.bytes) !== pair.sha256
  ) {
    return refuse('invalid-input');
  }
  try {
    return decodeExact(
      { bytes: new Uint8Array(pair.bytes), sha256: pair.sha256 },
      parser,
    );
  } catch {
    return refuse('invalid-input');
  }
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Expected original owner receipt for a locked scope and exact result digest. */
function publicationOf(locked, resultSha) {
  const { scope, baseSequence } = locked.binding;
  try {
    const { bytes, sha256 } = encodeExact(
      [
        PUBLISHED_TAG,
        scope.operationId,
        scope.missionId,
        resultSha,
        scope.reservedSceneId,
        baseSequence + 1,
      ],
      parsePublication,
    );
    return { bytes: Buffer.from(bytes), sha256 };
  } catch {
    return refuse('custody-conflict');
  }
}

export function createOwnerPublication({
  afterSceneInsert,
  lockScope,
  bindingMatches,
}) {
  if (typeof afterSceneInsert !== 'function') {
    throw new TypeError('afterSceneInsert hook is required');
  }

  async function lockBound(tx, binding) {
    const locked = await lockScope(tx, binding?.scope?.operationId);
    if (locked === null) return refuse('missing');
    if (!bindingMatches(binding, locked)) return refuse('conflict');
    return locked;
  }

  // Safe receipt disclosure: owner enabled, exact captured owner/epoch; no frontier/view/liveness.
  function disclosed(locked) {
    return (
      locked.owner.enabled === true &&
      locked.owner.grant_epoch === locked.grantEpoch &&
      locked.binding.grantEpoch === locked.grantEpoch
    );
  }

  /** Verifies the stored original receipt and its scene against the claimed published state. */
  async function verifyPublished(tx, locked) {
    const { op, binding } = locked;
    if (
      op.result_sha === null ||
      op.publication_bytes === null ||
      !isSha256(op.result_sha)
    ) {
      return refuse('custody-conflict');
    }
    const stored = Buffer.from(op.publication_bytes);
    const expected = publicationOf(locked, op.result_sha);
    if (!sameBytes(stored, expected.bytes)) return refuse('custody-conflict');
    const scenes = await selectRows(
      tx,
      sql`SELECT scene_id, campaign_id, operation_id, sequence, result_sha, choice_key FROM fixture_scene WHERE operation_id = ${binding.scope.operationId} FOR UPDATE`,
    );
    if (
      scenes.length !== 1 ||
      scenes[0].scene_id !== binding.scope.reservedSceneId ||
      scenes[0].campaign_id !== binding.scope.campaignId ||
      scenes[0].sequence !== binding.baseSequence + 1 ||
      scenes[0].result_sha !== op.result_sha ||
      scenes[0].choice_key !== CHOICE_KEY
    ) {
      return refuse('custody-conflict');
    }
    return Object.freeze({ bytes: stored, sha256: expected.sha256 });
  }

  async function publish(tx, binding, result, body, seal) {
    const resultTuple = decode(result, parseResult);
    const bodyTuple = decode(body, parseBody);
    const sealTuple = decode(seal, parseSeal);
    const locked = await lockBound(tx, binding);
    // Step 3: disclosure under the same locks, before reading any published receipt.
    if (!disclosed(locked)) return refuse('authority-revoked');
    const { op } = locked;
    const { scope } = locked.binding;
    const scopeArr = locked.tuple[1];

    // Step 4: matching historical receipt returns the original bytes with no mutation.
    if (op.phase === 'published') {
      const original = await verifyPublished(tx, locked);
      if (op.result_sha !== result.sha256) return refuse('conflict');
      return original;
    }

    // Step 5: fresh mutation eligibility.
    if (
      op.phase !== 'running' &&
      op.phase !== 'held' &&
      op.phase !== 'uncertain'
    ) {
      return refuse('conflict');
    }
    if (!locked.binding.active) return refuse('authority-revoked');
    if (binding.version !== op.version) return refuse('stale');
    if (op.version >= MAX_VERSION) return refuse('conflict');

    // Exact result/body/seal chain scoped to this operation.
    if (
      !sameJson(resultTuple[1], scopeArr) ||
      !sameJson(bodyTuple[1], scopeArr) ||
      !sameJson(sealTuple[1], scopeArr) ||
      resultTuple[6] !== body.sha256 ||
      sealTuple[2] !== body.sha256 ||
      resultTuple[7] !== seal.sha256
    ) {
      return refuse('conflict');
    }

    // Owner effects: both settled (no pending effect) and stage fence 1 with the stored seal.
    const effects = await selectRows(
      tx,
      sql`SELECT owner_receipt_id, ordinal, state FROM fixture_effect WHERE operation_id = ${scope.operationId} ORDER BY ordinal ASC FOR UPDATE`,
    );
    if (
      effects.length !== 2 ||
      effects[0].ordinal !== 1 ||
      effects[1].ordinal !== 2 ||
      effects.some((e) => e.state !== 'settled')
    ) {
      return refuse('conflict');
    }
    const stages = await selectRows(
      tx,
      sql`SELECT stage_id, fence, sealed_body_sha, seal_bytes, seal_sha FROM fixture_stage WHERE operation_id = ${scope.operationId} FOR UPDATE`,
    );
    if (
      stages.length !== 1 ||
      stages[0].fence !== 1 ||
      stages[0].sealed_body_sha !== body.sha256 ||
      stages[0].seal_sha !== seal.sha256 ||
      stages[0].seal_bytes === null ||
      !sameBytes(stages[0].seal_bytes, seal.bytes) ||
      stages[0].stage_id !== sealTuple[3] ||
      stages[0].stage_id !== effects[1].owner_receipt_id
    ) {
      return refuse('conflict');
    }

    // Prior choice: a continuation requires the exact offered key on the captured base scene.
    if (locked.binding.baseSceneId !== null) {
      const prior = await selectRows(
        tx,
        sql`SELECT choice_key FROM fixture_scene WHERE scene_id = ${locked.binding.baseSceneId} AND campaign_id = ${scope.campaignId} AND sequence = ${locked.binding.baseSequence} FOR UPDATE`,
      );
      if (prior.length !== 1 || prior[0].choice_key !== CHOICE_KEY) {
        return refuse('conflict');
      }
    }

    const publication = publicationOf(locked, result.sha256);
    const label = bodyTuple[4][2];
    const inserted = await selectRows(
      tx,
      sql`INSERT INTO fixture_scene (scene_id, campaign_id, operation_id, sequence, result_sha, choice_key, choice_label) VALUES (${scope.reservedSceneId}, ${scope.campaignId}, ${scope.operationId}, ${locked.binding.baseSequence + 1}, ${result.sha256}, ${CHOICE_KEY}, ${label}) RETURNING scene_id`,
    );
    if (inserted.length !== 1) return refuse('conflict');

    // Fixture-only seam: synchronous, after the awaited real INSERT, before any selector/owner/D06
    // change. It returns undefined or throws (the throw rolls back the caller-owned transaction).
    const hooked = afterSceneInsert({
      operationId: scope.operationId,
      sceneId: scope.reservedSceneId,
      resultSha: result.sha256,
    });
    if (hooked !== undefined) {
      throw new TypeError('afterSceneInsert must return undefined');
    }

    const head = await selectRows(
      tx,
      sql`UPDATE fixture_campaign SET head_sequence = ${locked.binding.baseSequence + 1}, head_scene_id = ${scope.reservedSceneId}, active_operation_id = NULL WHERE campaign_id = ${scope.campaignId} AND active_operation_id = ${scope.operationId} AND head_sequence = ${locked.binding.baseSequence} RETURNING campaign_id`,
    );
    if (head.length !== 1) return refuse('conflict');
    // Latest accepted status evidence is retained unchanged; only phase/version/receipt change.
    const updated = await selectRows(
      tx,
      sql`UPDATE fixture_operation SET phase = 'published', version = version + 1, result_sha = ${result.sha256}, publication_bytes = ${publication.bytes} WHERE operation_id = ${scope.operationId} AND version = ${op.version} AND phase = ${op.phase} RETURNING version`,
    );
    if (updated.length !== 1) return refuse('stale');
    return Object.freeze({
      bytes: publication.bytes,
      sha256: publication.sha256,
    });
  }

  async function readPublished(tx, binding) {
    const locked = await lockBound(tx, binding);
    if (!disclosed(locked)) return refuse('authority-revoked');
    if (locked.op.phase !== 'published') {
      // Not published: absent; a stray receipt on an unpublished row is custody conflict.
      if (
        locked.op.result_sha !== null ||
        locked.op.publication_bytes !== null
      ) {
        return refuse('custody-conflict');
      }
      return null;
    }
    return verifyPublished(tx, locked);
  }

  return Object.freeze({ publish, readPublished });
}
