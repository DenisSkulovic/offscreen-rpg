import type { NativeAttemptBinding, WireBinding } from '../contracts.js';
import { sha256CanonicalJson } from '../encoding.js';
import { inferenceAttempt, inferenceOperation } from '../schema/operations.js';
import type { DispatchReceipt } from './permits.js';

export function wireFromAttempt(
  row: typeof inferenceAttempt.$inferSelect,
): WireBinding {
  return {
    wireHash: row.wireHash,
    wireBytes: row.wireBytes,
    phase: row.phase,
    routeHash: row.routeHash,
  };
}

export function wireExactMatch(left: WireBinding, right: WireBinding): boolean {
  return (
    left.wireHash === right.wireHash &&
    left.wireBytes === right.wireBytes &&
    left.phase === right.phase &&
    left.routeHash === right.routeHash
  );
}

const INVOKE_MODEL_ACTIVITY_TYPE = 'invokeModel';

function encodeOpaqueUtf8(value: string): Buffer {
  const buffer = Buffer.from(value, 'utf8');
  if (buffer.length === 0 || buffer.length > 256) {
    throw new Error('opaque_bounds');
  }
  return buffer;
}

function bufferToUtf8(value: Buffer): string {
  return value.toString('utf8');
}

function bufferEquals(left: Buffer, right: Buffer): boolean {
  return left.length === right.length && left.equals(right);
}

function nativeRunFromRow(
  row: typeof inferenceOperation.$inferSelect,
): Readonly<{
  namespaceId: string;
  namespaceName: string;
  workflowId: string;
  runNativeId: string;
  workflowType: string;
  taskQueue: string;
}> {
  return {
    namespaceId: row.namespaceId,
    namespaceName: bufferToUtf8(row.namespaceName),
    workflowId: bufferToUtf8(row.workflowId),
    runNativeId: bufferToUtf8(row.runNativeId),
    workflowType: bufferToUtf8(row.workflowType),
    taskQueue: bufferToUtf8(row.taskQueue),
  };
}

function nativeRunMatches(
  stored: ReturnType<typeof nativeRunFromRow>,
  native: NativeAttemptBinding,
): boolean {
  return (
    stored.namespaceId === native.namespaceId &&
    stored.namespaceName === native.namespaceName &&
    stored.workflowId === native.workflowId &&
    stored.runNativeId === native.runNativeId &&
    stored.workflowType === native.workflowType &&
    stored.taskQueue === native.taskQueue
  );
}

function validateRemoteInvokeModel(native: NativeAttemptBinding): boolean {
  if (
    native.activityType !== INVOKE_MODEL_ACTIVITY_TYPE ||
    native.isLocal ||
    !native.inWorkflow
  ) {
    return false;
  }
  return (
    native.nativeAttempt === 1 && Number.isSafeInteger(native.nativeAttempt)
  );
}

function buildExpectedPersistedDispatchReceipt(
  operation: typeof inferenceOperation.$inferSelect,
  attempt: typeof inferenceAttempt.$inferSelect,
  nativeActivityId: string,
  storedReceipt: Record<string, unknown>,
): Record<string, unknown> | null {
  if (attempt.dispatchAt === null) {
    return null;
  }
  const platformRevision = storedReceipt.platformRevision;
  const grantRevision = storedReceipt.grantRevision;
  if (
    typeof platformRevision !== 'number' ||
    typeof grantRevision !== 'number' ||
    !Number.isSafeInteger(platformRevision) ||
    !Number.isSafeInteger(grantRevision)
  ) {
    return null;
  }
  return {
    schemaVersion: 1,
    operationId: operation.id,
    attemptId: attempt.id,
    ordinal: attempt.ordinal,
    dispatchAtMs: attempt.dispatchAt.getTime(),
    platformRevision,
    grantRevision,
    planHash: operation.planHash,
    routeHash: attempt.routeHash,
    wireHash: attempt.wireHash,
    wireBytes: attempt.wireBytes,
    phase: attempt.phase,
    activityId: nativeActivityId,
    namespaceId: operation.namespaceId,
    grantId: operation.grantId,
    platformId: operation.platformId,
  };
}

/**
 * Validates persisted dispatch identity from the original operation and attempt rows only.
 * Revisions come from the operation, not from the stored receipt. Does not build a permit.
 */
export function validateStoredDispatchIdentity(
  operation: typeof inferenceOperation.$inferSelect,
  attempt: typeof inferenceAttempt.$inferSelect,
): boolean {
  if (
    attempt.operationId !== operation.id ||
    attempt.routeHash !== operation.routeHash ||
    attempt.dispatchAt === null ||
    !Number.isSafeInteger(attempt.dispatchAt.getTime()) ||
    attempt.dispatchHash === null ||
    typeof attempt.dispatchReceipt !== 'object' ||
    attempt.dispatchReceipt === null ||
    Array.isArray(attempt.dispatchReceipt)
  ) {
    return false;
  }
  let activityId: string;
  try {
    activityId = bufferToUtf8(attempt.activityId);
    if (!bufferEquals(attempt.activityId, encodeOpaqueUtf8(activityId))) {
      return false;
    }
  } catch {
    return false;
  }
  const expected = buildExpectedPersistedDispatchReceipt(
    operation,
    attempt,
    activityId,
    {
      platformRevision: operation.platformRevision,
      grantRevision: operation.grantRevision,
    },
  );
  if (expected === null) {
    return false;
  }
  try {
    const storedCanonical = sha256CanonicalJson(attempt.dispatchReceipt);
    return (
      storedCanonical === sha256CanonicalJson(expected) &&
      storedCanonical === attempt.dispatchHash
    );
  } catch {
    return false;
  }
}

export function dispatchPermitIdentityMatches(
  permitReceipt: DispatchReceipt,
  attempt: typeof inferenceAttempt.$inferSelect,
  operation: typeof inferenceOperation.$inferSelect,
): boolean {
  if (
    attempt.dispatchHash === null ||
    attempt.dispatchReceipt === null ||
    attempt.dispatchAt === null
  ) {
    return false;
  }
  if (attempt.dispatchHash !== permitReceipt.dispatchHash) {
    return false;
  }
  if (permitReceipt.attemptId !== attempt.id) {
    return false;
  }
  if (permitReceipt.operationId !== attempt.operationId) {
    return false;
  }
  if (permitReceipt.operationId !== operation.id) {
    return false;
  }
  if (permitReceipt.ordinal !== attempt.ordinal) {
    return false;
  }
  if (permitReceipt.dispatchAtMs !== attempt.dispatchAt.getTime()) {
    return false;
  }

  const native = permitReceipt.native;
  if (!validateRemoteInvokeModel(native)) {
    return false;
  }
  const storedRun = nativeRunFromRow(operation);
  if (!nativeRunMatches(storedRun, native)) {
    return false;
  }
  try {
    if (!bufferEquals(attempt.activityId, encodeOpaqueUtf8(native.activityId))) {
      return false;
    }
  } catch {
    return false;
  }

  const wire = permitReceipt.wire;
  if (
    wire.wireHash !== attempt.wireHash ||
    wire.wireBytes !== attempt.wireBytes ||
    wire.phase !== attempt.phase ||
    wire.routeHash !== attempt.routeHash
  ) {
    return false;
  }

  if (typeof attempt.dispatchReceipt !== 'object' || attempt.dispatchReceipt === null) {
    return false;
  }
  const storedReceipt = attempt.dispatchReceipt as Record<string, unknown>;
  if (
    typeof storedReceipt.planHash !== 'string' ||
    permitReceipt.planHash !== storedReceipt.planHash ||
    permitReceipt.planHash !== operation.planHash ||
    storedReceipt.planHash !== operation.planHash ||
    permitReceipt.platformRevision !== storedReceipt.platformRevision ||
    permitReceipt.grantRevision !== storedReceipt.grantRevision
  ) {
    return false;
  }

  const expected = buildExpectedPersistedDispatchReceipt(
    operation,
    attempt,
    native.activityId,
    storedReceipt,
  );
  if (expected === null) {
    return false;
  }
  let storedCanonical: string;
  let expectedCanonical: string;
  try {
    storedCanonical = sha256CanonicalJson(attempt.dispatchReceipt);
    expectedCanonical = sha256CanonicalJson(expected);
  } catch {
    return false;
  }
  if (storedCanonical !== expectedCanonical) {
    return false;
  }
  if (storedCanonical !== attempt.dispatchHash) {
    return false;
  }
  return true;
}