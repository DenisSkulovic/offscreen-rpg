// D06 E1 fixture owner effects (test-only; no registry linkage, no ordinary app activation).
// 06 T02: exact reserve/settle/read/seal over fixture_effect and fixture_stage (CONTRACT section 3).
// Called by authority.mjs with its locked-scope helpers; every method runs inside the caller-owned
// managed transaction `tx`. Lock order: owner/campaign/operation (lockScope), then effects by
// ascending ordinal, then stage. Never touches D06 invocation/execution rows or locks.
import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { types } from 'node:util';
import { sql } from 'drizzle-orm';
import {
  CAPABILITY_READ,
  CAPABILITY_STAGE,
  EFFECT_TAG,
  INVOKE_TAG,
  PREPARE_TAG,
  RECIPE,
  SEAL_TAG,
  isLocalId,
  isSha256,
  parseBody,
  parseEffectReceipt,
  parseInvocationRequest,
  parsePresentation,
  parseSeal,
} from '@offscreen/story-execution/contracts';
import {
  CustodyRefusal,
  decodeExact,
  encodeExact,
} from '@offscreen/story-execution/server';

const READ_VALUE_TAG = 'fixture.read-value.v1';
const STAGE_VALUE_TAG = 'fixture.stage-value.v1';
const CANDIDATE_TITLE = 'Fixture scene';
const CANDIDATE_LABEL = 'Continue';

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

/** Compact canonical bytes of a fixed tuple built from validated primitives. */
function enc(tuple) {
  const bytes = Buffer.from(JSON.stringify(tuple), 'utf8');
  return { bytes, sha256: sha256Hex(bytes) };
}

/** Validated canonical bytes through a fixed tuple parser (refuses oversize/malformed). */
function canon(tuple, parser) {
  try {
    const { bytes, sha256 } = encodeExact(tuple, parser);
    return { bytes: Buffer.from(bytes), sha256 };
  } catch {
    return refuse('invalid-input');
  }
}

/** Decode a caller-supplied ExactBytes pair through a fixed parser; malformed is invalid-input. */
function decode(pair, parser) {
  try {
    return decodeExact(pair, parser);
  } catch {
    return refuse('invalid-input');
  }
}

/** Own-data-field object with exactly `keys`; no proxy, accessor or extra property is read. */
function ownFields(value, keys) {
  if (value === null || typeof value !== 'object' || types.isProxy(value)) {
    return refuse('invalid-input');
  }
  const own = Reflect.ownKeys(value);
  if (own.length !== keys.length) return refuse('invalid-input');
  const out = {};
  for (const key of keys) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (d === undefined || !('value' in d)) return refuse('invalid-input');
    out[key] = d.value;
  }
  return out;
}

/** Exact bytes pair compared byte-for-byte and by recomputed digest against expected bytes. */
function pairEquals(pair, expected) {
  const f = ownFields(pair, ['bytes', 'sha256']);
  return (
    f.bytes instanceof Uint8Array &&
    !types.isProxy(f.bytes) &&
    isSha256(f.sha256) &&
    sha256Hex(f.bytes) === f.sha256 &&
    f.sha256 === expected.sha256 &&
    sameBytes(f.bytes, expected.bytes)
  );
}

/** Facts independently reconstructed from the locked immutable capture. */
function factsOf(locked) {
  const { binding, tuple } = locked;
  const scopeArr = tuple[1];
  const kind = tuple[2];
  const baseSequence = tuple[3];
  const viewId = tuple[5];
  const grantEpoch = tuple[6];
  const prepare = enc([
    PREPARE_TAG,
    binding.capture.sha256,
    RECIPE,
    viewId,
    grantEpoch,
  ]);
  const request = (ordinal) =>
    enc([
      INVOKE_TAG,
      scopeArr,
      prepare.sha256,
      ordinal,
      ordinal === 1 ? CAPABILITY_READ : CAPABILITY_STAGE,
      viewId,
      grantEpoch,
    ]);
  const readValue = enc([READ_VALUE_TAG, viewId, baseSequence]);
  const stageValue = enc([
    STAGE_VALUE_TAG,
    binding.scope.operationId,
    readValue.sha256,
  ]);
  return {
    scopeArr,
    kind,
    request,
    value: (ordinal) => (ordinal === 1 ? readValue : stageValue),
    readValue,
    stageValue,
  };
}

function receiptOf(row) {
  return canon(
    [
      EFFECT_TAG,
      row.invocation_id,
      row.request_sha,
      row.ordinal === 1 ? 'read' : 'stage',
      row.owner_receipt_id,
      row.value_sha,
    ],
    parseEffectReceipt,
  );
}

function presentationOf(row) {
  return canon(
    [
      row.ordinal,
      row.invocation_id,
      row.request_sha,
      receiptOf(row).sha256,
      row.ordinal === 1 ? 's1' : 'a1',
      row.value_sha,
    ],
    parsePresentation,
  );
}

/** A settled owner row must hold exactly the fixed value and request for its ordinal. */
function verifySettled(facts, row) {
  const value = facts.value(row.ordinal);
  if (
    row.state !== 'settled' ||
    row.value_bytes === null ||
    row.value_sha !== value.sha256 ||
    !sameBytes(row.value_bytes, value.bytes) ||
    row.request_sha !== facts.request(row.ordinal).sha256
  ) {
    refuse('conflict');
  }
}

export function createEffectMethods({ lockScope, bindingMatches }) {
  async function lockEffectScope(tx, binding) {
    const locked = await lockScope(tx, binding?.scope?.operationId);
    if (locked === null) return refuse('missing');
    if (!bindingMatches(binding, locked)) return refuse('conflict');
    return locked;
  }

  // Effects are private effects: never for an inactive retained binding.
  function requireActive(locked) {
    if (!locked.binding.active) refuse('authority-revoked');
  }

  // Fresh mutation only while the owner operation is running; exact replay bypasses this only.
  function requireRunning(locked) {
    if (locked.op.phase !== 'running') refuse('conflict');
  }

  async function lockEffects(tx, operationId) {
    return selectRows(
      tx,
      sql`SELECT owner_receipt_id, operation_id, invocation_id, ordinal, request_sha, value_bytes, value_sha, state FROM fixture_effect WHERE operation_id = ${operationId} ORDER BY ordinal ASC FOR UPDATE`,
    );
  }

  async function lockStage(tx, operationId) {
    const rows = await selectRows(
      tx,
      sql`SELECT operation_id, stage_id, fence, sealed_body_sha, seal_bytes, seal_sha FROM fixture_stage WHERE operation_id = ${operationId} FOR UPDATE`,
    );
    if (rows.length !== 1) return refuse('conflict');
    return rows[0];
  }

  /**
   * Owner-independent check of the detached PriorRead against its own settled unique ordinal 1
   * row: original read request reconstructed from the locked capture, exact owner receipt, fixed
   * value and presentation tuple. Does not read or lock D06 invocation rows.
   */
  function validatePrior(facts, row1, prior) {
    const f = ownFields(prior, [
      'invocationId',
      'request',
      'receipt',
      'value',
      'presentation',
    ]);
    if (!isLocalId(f.invocationId)) return refuse('invalid-input');
    decode(f.request, parseInvocationRequest);
    decode(f.receipt, parseEffectReceipt);
    decode(f.presentation, parsePresentation);
    if (row1 === undefined) return refuse('conflict');
    verifySettled(facts, row1);
    if (
      f.invocationId !== row1.invocation_id ||
      !pairEquals(f.request, facts.request(1)) ||
      !pairEquals(f.receipt, receiptOf(row1)) ||
      !pairEquals(f.value, facts.readValue) ||
      !pairEquals(f.presentation, presentationOf(row1))
    ) {
      return refuse('conflict');
    }
    return undefined;
  }

  function checkPriorShape(ordinal, prior) {
    if (
      ordinal === 1 ? prior !== null : prior === null || prior === undefined
    ) {
      refuse('invalid-input');
    }
  }

  async function reserveEffect(tx, binding, invocationId, request, priorRead) {
    if (!isLocalId(invocationId)) refuse('invalid-input');
    const req = decode(request, parseInvocationRequest);
    const ordinal = req[3];
    checkPriorShape(ordinal, priorRead);
    const locked = await lockEffectScope(tx, binding);
    requireActive(locked);
    const facts = factsOf(locked);
    if (!pairEquals(request, facts.request(ordinal))) refuse('conflict');

    const rows = await lockEffects(tx, locked.binding.scope.operationId);
    const row1 = rows.find((r) => r.ordinal === 1);
    if (ordinal === 2) validatePrior(facts, row1, priorRead);
    const own = rows.find((r) => r.ordinal === ordinal);
    if (own !== undefined) {
      if (
        own.invocation_id !== invocationId ||
        own.request_sha !== request.sha256
      ) {
        refuse('conflict');
      }
      return Object.freeze({
        invocationId: own.invocation_id,
        requestSha: own.request_sha,
        ownerReceiptId: own.owner_receipt_id,
      });
    }
    if (rows.some((r) => r.invocation_id === invocationId)) refuse('conflict');
    const taken = await selectRows(
      tx,
      sql`SELECT 1 AS taken FROM fixture_effect WHERE invocation_id = ${invocationId}`,
    );
    if (taken.length !== 0) refuse('conflict');
    requireRunning(locked);

    // Ordinal 2 reuses the owner stage ID reserved at admission as its owner receipt ID.
    let ownerReceiptId;
    if (ordinal === 2) {
      const stage = await lockStage(tx, locked.binding.scope.operationId);
      if (stage.fence !== 0 || stage.sealed_body_sha !== null) {
        refuse('conflict');
      }
      ownerReceiptId = stage.stage_id;
    } else {
      ownerReceiptId = randomUUID();
    }
    const inserted = await selectRows(
      tx,
      sql`INSERT INTO fixture_effect (owner_receipt_id, operation_id, invocation_id, ordinal, request_sha, state) VALUES (${ownerReceiptId}, ${locked.binding.scope.operationId}, ${invocationId}, ${ordinal}, ${request.sha256}, 'reserved') RETURNING owner_receipt_id`,
    );
    if (inserted.length !== 1) refuse('conflict');
    return Object.freeze({
      invocationId,
      requestSha: request.sha256,
      ownerReceiptId,
    });
  }

  async function settleEffect(tx, binding, reservation, priorRead) {
    const r = ownFields(reservation, [
      'invocationId',
      'requestSha',
      'ownerReceiptId',
    ]);
    if (
      !isLocalId(r.invocationId) ||
      !isSha256(r.requestSha) ||
      !isLocalId(r.ownerReceiptId)
    ) {
      refuse('invalid-input');
    }
    const locked = await lockEffectScope(tx, binding);
    requireActive(locked);
    const facts = factsOf(locked);
    const operationId = locked.binding.scope.operationId;

    const rows = await lockEffects(tx, operationId);
    const row = rows.find((x) => x.owner_receipt_id === r.ownerReceiptId);
    if (row === undefined) return refuse('missing');
    if (
      row.invocation_id !== r.invocationId ||
      row.request_sha !== r.requestSha
    ) {
      return refuse('conflict');
    }
    checkPriorShape(row.ordinal, priorRead);
    if (row.request_sha !== facts.request(row.ordinal).sha256) {
      return refuse('conflict');
    }
    if (row.ordinal === 2) {
      validatePrior(
        facts,
        rows.find((x) => x.ordinal === 1),
        priorRead,
      );
    }
    const stage = row.ordinal === 2 ? await lockStage(tx, operationId) : null;

    if (row.state === 'settled') {
      verifySettled(facts, row);
      if (stage !== null && stage.fence !== 1) refuse('conflict');
      return receiptOf(row);
    }
    requireRunning(locked);
    const value = facts.value(row.ordinal);
    if (stage !== null) {
      if (stage.fence !== 0 || stage.sealed_body_sha !== null)
        refuse('conflict');
      if (stage.stage_id !== row.owner_receipt_id) refuse('conflict');
    }
    const settled = await selectRows(
      tx,
      sql`UPDATE fixture_effect SET value_bytes = ${value.bytes}, value_sha = ${value.sha256}, state = 'settled' WHERE owner_receipt_id = ${row.owner_receipt_id} AND state = 'reserved' RETURNING owner_receipt_id`,
    );
    if (settled.length !== 1) refuse('conflict');
    if (stage !== null) {
      const fenced = await selectRows(
        tx,
        sql`UPDATE fixture_stage SET fence = 1 WHERE operation_id = ${operationId} AND fence = 0 RETURNING fence`,
      );
      if (fenced.length !== 1) refuse('conflict');
    }
    return receiptOf({
      ...row,
      value_bytes: value.bytes,
      value_sha: value.sha256,
      state: 'settled',
    });
  }

  async function readEffect(tx, binding, invocationId) {
    if (!isLocalId(invocationId)) refuse('invalid-input');
    const locked = await lockEffectScope(tx, binding);
    requireActive(locked);
    const facts = factsOf(locked);
    const rows = await lockEffects(tx, locked.binding.scope.operationId);
    const row = rows.find((x) => x.invocation_id === invocationId);
    if (row === undefined || row.state !== 'settled') return null;
    verifySettled(facts, row);
    const value = facts.value(row.ordinal);
    return Object.freeze({
      receipt: receiptOf(row),
      value: Object.freeze({
        bytes: Buffer.from(value.bytes),
        sha256: value.sha256,
      }),
    });
  }

  async function seal(tx, binding, body) {
    const tuple = decode(body, parseBody);
    const locked = await lockEffectScope(tx, binding);
    requireActive(locked);
    const facts = factsOf(locked);
    const operationId = locked.binding.scope.operationId;
    if (JSON.stringify(tuple[1]) !== JSON.stringify(facts.scopeArr)) {
      refuse('conflict');
    }

    const rows = await lockEffects(tx, operationId);
    const stage = await lockStage(tx, operationId);
    const [row1, row2] = [1, 2].map((o) => rows.find((x) => x.ordinal === o));
    if (row1 === undefined || row2 === undefined) return refuse('conflict');
    verifySettled(facts, row1);
    verifySettled(facts, row2);
    if (stage.fence !== 1 || stage.stage_id !== row2.owner_receipt_id) {
      return refuse('conflict');
    }
    // Candidate and both presentations must be exactly the owner's own settled rows.
    const label = facts.kind === 'opening' ? 'Opening ' : 'Continuation ';
    const expectedCandidate = [
      CANDIDATE_TITLE,
      `${label}${facts.readValue.sha256} ${facts.stageValue.sha256}`,
      CANDIDATE_LABEL,
    ];
    const presentations = [presentationOf(row1), presentationOf(row2)];
    if (
      JSON.stringify(tuple[4]) !== JSON.stringify(expectedCandidate) ||
      JSON.stringify(tuple[5]) !==
        JSON.stringify(presentations.map((p) => JSON.parse(p.bytes.toString())))
    ) {
      return refuse('conflict');
    }

    const sealed = canon(
      [SEAL_TAG, facts.scopeArr, body.sha256, stage.stage_id, 1],
      parseSeal,
    );
    if (stage.sealed_body_sha !== null) {
      // Original bytes stored once; only the same body replays them.
      if (
        stage.sealed_body_sha !== body.sha256 ||
        stage.seal_sha !== sealed.sha256 ||
        stage.seal_bytes === null ||
        !sameBytes(stage.seal_bytes, sealed.bytes)
      ) {
        return refuse('conflict');
      }
      return Object.freeze({
        bytes: Buffer.from(stage.seal_bytes),
        sha256: stage.seal_sha,
      });
    }
    requireRunning(locked);
    const updated = await selectRows(
      tx,
      sql`UPDATE fixture_stage SET sealed_body_sha = ${body.sha256}, seal_bytes = ${sealed.bytes}, seal_sha = ${sealed.sha256} WHERE operation_id = ${operationId} AND fence = 1 AND sealed_body_sha IS NULL RETURNING fence`,
    );
    if (updated.length !== 1) return refuse('conflict');
    return Object.freeze(sealed);
  }

  return Object.freeze({ reserveEffect, settleEffect, readEffect, seal });
}
