/**
 * Fixed named tuple types and strict parsers (CONTRACT section 2).
 * Parsers accept already-decoded data only and return a detached copy or null.
 * Trusted Node capture (proxy/accessor reflection, canonical bytes, digests) is server-side.
 * Syntactic validity is never authority; cross-tuple equality is enforced by the server.
 */
import {
  FIXTURE_QUEUE,
  FIXTURE_WORKFLOW_ID_PREFIX,
  FIXTURE_WORKFLOW_TYPE,
  isLocalId,
  isNativeNamespaceId,
  isNativeRunId,
  isOwnerId,
  isScalarString,
  isSha256,
  type LocalId,
  type NativeNamespaceId,
  type NativeRunId,
  type Sha256,
} from './identity.js';

export const CAPTURE_TAG = 'story-execution.fixture-capture.v1';
export const START_TAG = 'story-execution.start.v1';
export const PREPARE_TAG = 'story-execution.fixture-prepare.v1';
export const INVOKE_TAG = 'story-execution.fixture-invoke.v1';
export const EFFECT_TAG = 'story-execution.fixture-effect.v1';
export const TERMINAL_TAG = 'story-execution.fixture-terminal.v1';
export const OBSERVATIONS_TAG = 'story-execution.fixture-observations.v1';
export const DELIVERY_TAG = 'story-execution.delivery.v1';
export const BODY_TAG = 'story-execution.fixture-body.v1';
export const SEAL_TAG = 'story-execution.fixture-seal.v1';
export const RESULT_TAG = 'story-execution.result.v1';
export const PUBLISHED_TAG = 'story-execution.fixture-published.v1';
export const RECIPE = 'fixture-recipe.v1';
export const BODY_KIND = 'fixture-body.v1';
export const DECISION_KEY = 'continue.v1';
export const NAMESPACE_NAME_PREFIX = 'offscreen-agent-poc-';

export const CAPABILITY_READ = 'fixture.read.v1';
export const CAPABILITY_STAGE = 'fixture.stage.v1';

const MAX_GRANT_EPOCH = 2147483647;
const MAX_SEQUENCE = 1000;
const KIB = 1024;

export type ScopeTuple = readonly [
  ownerId: string,
  campaignId: LocalId,
  operationId: LocalId,
  missionId: LocalId,
  reservedSceneId: LocalId,
];
export type CaptureKind = 'opening' | 'decision';
export type CaptureTuple = readonly [
  tag: typeof CAPTURE_TAG,
  scope: ScopeTuple,
  kind: CaptureKind,
  baseSequence: number,
  baseSceneId: LocalId | null,
  viewId: LocalId,
  grantEpoch: number,
  input: string,
];
export type NativeRouteTuple = readonly [
  namespaceId: NativeNamespaceId,
  namespaceName: string,
  workflowId: string,
  workflowType: typeof FIXTURE_WORKFLOW_TYPE,
  queue: typeof FIXTURE_QUEUE,
  bundleSha: Sha256,
];
export type StartTuple = readonly [
  tag: typeof START_TAG,
  operationId: LocalId,
  missionId: LocalId,
  captureSha: Sha256,
  bundleSha: Sha256,
];
export type PreparationTuple = readonly [
  tag: typeof PREPARE_TAG,
  captureSha: Sha256,
  recipe: typeof RECIPE,
  viewId: LocalId,
  grantEpoch: number,
];
export type InvocationOrdinal = 1 | 2;
export type InvocationCapability =
  typeof CAPABILITY_READ | typeof CAPABILITY_STAGE;
export type InvocationRequestTuple = readonly [
  tag: typeof INVOKE_TAG,
  scope: ScopeTuple,
  prepareSha: Sha256,
  ordinal: InvocationOrdinal,
  capability: InvocationCapability,
  viewId: LocalId,
  grantEpoch: number,
];
export type EffectKind = 'read' | 'stage';
export type EffectReceiptTuple = readonly [
  tag: typeof EFFECT_TAG,
  invocationId: LocalId,
  requestSha: Sha256,
  kind: EffectKind,
  ownerReceiptId: LocalId,
  valueSha: Sha256,
];
export type PresentationTuple = readonly [
  ordinal: InvocationOrdinal,
  invocationId: LocalId,
  requestSha: Sha256,
  effectSha: Sha256,
  label: 's1' | 'a1',
  valueSha: Sha256,
];
export type CandidateTuple = readonly [
  title: string,
  paragraph: string,
  choiceLabel: string,
];
export type TerminalStatus =
  'completed' | 'denied' | 'failed' | 'limit-reached' | 'uncertain';
export type TerminalTuple = readonly [
  tag: typeof TERMINAL_TAG,
  prepareSha: Sha256,
  status: TerminalStatus,
  candidate: CandidateTuple | null,
];
export type ObservationsTuple = readonly [
  tag: typeof OBSERVATIONS_TAG,
  scope: ScopeTuple,
  prepareSha: Sha256,
  stageFence: 0 | 1,
  presentations: readonly PresentationTuple[],
];
export type DeliveryTuple = readonly [
  tag: typeof DELIVERY_TAG,
  scope: ScopeTuple,
  runId: NativeRunId,
  deliveryId: LocalId,
  prepareSha: Sha256,
  terminalSha: Sha256,
  observationsSha: Sha256,
];
export type BodyTuple = readonly [
  tag: typeof BODY_TAG,
  scope: ScopeTuple,
  deliveryId: LocalId,
  deliverySha: Sha256,
  candidate: CandidateTuple,
  presentations: readonly [PresentationTuple, PresentationTuple],
];
export type SealTuple = readonly [
  tag: typeof SEAL_TAG,
  scope: ScopeTuple,
  bodySha: Sha256,
  stageReceiptId: LocalId,
  stageFence: 1,
];
export type ResultTuple = readonly [
  tag: typeof RESULT_TAG,
  scope: ScopeTuple,
  runId: NativeRunId,
  deliveryId: LocalId,
  deliverySha: Sha256,
  bodyKind: typeof BODY_KIND,
  bodySha: Sha256,
  sealSha: Sha256,
];
export type PublicationTuple = readonly [
  tag: typeof PUBLISHED_TAG,
  operationId: LocalId,
  missionId: LocalId,
  resultSha: Sha256,
  reservedSceneId: LocalId,
  sequence: number,
];

// ---- helpers -------------------------------------------------------------------------------

const encoder = new TextEncoder();

/** Compact ECMAScript JSON byte length; used only as a cap check on parsed, detached values. */
function encodedBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).length;
}

/** Exact dense plain array of length n with own data slots only; returns a detached copy. */
function slots(value: unknown, n: number): unknown[] | null {
  if (!Array.isArray(value) || value.length !== n) return null;
  if (Object.getPrototypeOf(value) !== Array.prototype) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== n + 1) return null;
  const out: unknown[] = [];
  for (let i = 0; i < n; i += 1) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    if (d === undefined || !('value' in d) || d.enumerable !== true)
      return null;
    out.push(d.value);
  }
  return out;
}

function isInt(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

function capped<T>(parsed: T, maxBytes: number): T | null {
  return encodedBytes(parsed) <= maxBytes ? parsed : null;
}

// ---- parsers -------------------------------------------------------------------------------

export function parseScopeTuple(value: unknown): ScopeTuple | null {
  const s = slots(value, 5);
  if (s === null) return null;
  const [ownerId, campaignId, operationId, missionId, sceneId] = s;
  if (!isOwnerId(ownerId)) return null;
  if (
    !isLocalId(campaignId) ||
    !isLocalId(operationId) ||
    !isLocalId(missionId) ||
    !isLocalId(sceneId)
  ) {
    return null;
  }
  return [ownerId, campaignId, operationId, missionId, sceneId];
}

export function parseCapture(value: unknown): CaptureTuple | null {
  const s = slots(value, 8);
  if (s === null || s[0] !== CAPTURE_TAG) return null;
  const scope = parseScopeTuple(s[1]);
  const [, , kind, seq, base, viewId, epoch, input] = s;
  if (scope === null) return null;
  if (kind !== 'opening' && kind !== 'decision') return null;
  if (!isInt(seq, 0, MAX_SEQUENCE)) return null;
  if (kind === 'opening') {
    if (seq !== 0 || base !== null) return null;
  } else if (seq < 1 || !isLocalId(base)) {
    return null;
  }
  if (!isLocalId(viewId) || !isInt(epoch, 1, MAX_GRANT_EPOCH)) return null;
  if (!isScalarString(input, 1, 4096, true)) return null;
  if (kind === 'decision' && input !== DECISION_KEY) return null;
  return capped(
    [
      CAPTURE_TAG,
      scope,
      kind,
      seq,
      base as LocalId | null,
      viewId,
      epoch,
      input,
    ] as const,
    8 * KIB,
  );
}

export function parseNativeRoute(value: unknown): NativeRouteTuple | null {
  const s = slots(value, 6);
  if (s === null) return null;
  const [nsId, nsName, workflowId, type, queue, bundleSha] = s;
  if (!isNativeNamespaceId(nsId)) return null;
  if (typeof nsName !== 'string' || nsName.length > 128) return null;
  if (!/^offscreen-agent-poc-[0-9a-f]{32}$/.test(nsName)) return null;
  if (
    typeof workflowId !== 'string' ||
    !workflowId.startsWith(FIXTURE_WORKFLOW_ID_PREFIX)
  )
    return null;
  if (!isLocalId(workflowId.slice(FIXTURE_WORKFLOW_ID_PREFIX.length)))
    return null;
  if (type !== FIXTURE_WORKFLOW_TYPE || queue !== FIXTURE_QUEUE) return null;
  if (!isSha256(bundleSha)) return null;
  return [
    nsId,
    nsName,
    workflowId,
    FIXTURE_WORKFLOW_TYPE,
    FIXTURE_QUEUE,
    bundleSha,
  ];
}

export function parseStart(value: unknown): StartTuple | null {
  const s = slots(value, 5);
  if (s === null || s[0] !== START_TAG) return null;
  const [, op, mission, captureSha, bundleSha] = s;
  if (
    !isLocalId(op) ||
    !isLocalId(mission) ||
    !isSha256(captureSha) ||
    !isSha256(bundleSha)
  )
    return null;
  return capped([START_TAG, op, mission, captureSha, bundleSha] as const, 512);
}

export function parsePreparation(value: unknown): PreparationTuple | null {
  const s = slots(value, 5);
  if (s === null || s[0] !== PREPARE_TAG || s[2] !== RECIPE) return null;
  const [, captureSha, , viewId, epoch] = s;
  if (
    !isSha256(captureSha) ||
    !isLocalId(viewId) ||
    !isInt(epoch, 1, MAX_GRANT_EPOCH)
  )
    return null;
  return capped([PREPARE_TAG, captureSha, RECIPE, viewId, epoch] as const, 512);
}

export function parseInvocationRequest(
  value: unknown,
): InvocationRequestTuple | null {
  const s = slots(value, 7);
  if (s === null || s[0] !== INVOKE_TAG) return null;
  const scope = parseScopeTuple(s[1]);
  const [, , prepareSha, ordinal, capability, viewId, epoch] = s;
  if (scope === null || !isSha256(prepareSha)) return null;
  if (
    ordinal === 1
      ? capability !== CAPABILITY_READ
      : ordinal === 2
        ? capability !== CAPABILITY_STAGE
        : true
  ) {
    return null;
  }
  if (!isLocalId(viewId) || !isInt(epoch, 1, MAX_GRANT_EPOCH)) return null;
  return capped(
    [
      INVOKE_TAG,
      scope,
      prepareSha,
      ordinal as InvocationOrdinal,
      capability as InvocationCapability,
      viewId,
      epoch,
    ] as const,
    2 * KIB,
  );
}

export function parseEffectReceipt(value: unknown): EffectReceiptTuple | null {
  const s = slots(value, 6);
  if (s === null || s[0] !== EFFECT_TAG) return null;
  const [, invocationId, requestSha, kind, receiptId, valueSha] = s;
  if (!isLocalId(invocationId) || !isSha256(requestSha)) return null;
  if (kind !== 'read' && kind !== 'stage') return null;
  if (!isLocalId(receiptId) || !isSha256(valueSha)) return null;
  return capped(
    [EFFECT_TAG, invocationId, requestSha, kind, receiptId, valueSha] as const,
    512,
  );
}

export function parsePresentation(value: unknown): PresentationTuple | null {
  const s = slots(value, 6);
  if (s === null) return null;
  const [ordinal, invocationId, requestSha, effectSha, label, valueSha] = s;
  if (ordinal === 1 ? label !== 's1' : ordinal === 2 ? label !== 'a1' : true)
    return null;
  if (
    !isLocalId(invocationId) ||
    !isSha256(requestSha) ||
    !isSha256(effectSha) ||
    !isSha256(valueSha)
  ) {
    return null;
  }
  return [
    ordinal as InvocationOrdinal,
    invocationId,
    requestSha,
    effectSha,
    label as 's1' | 'a1',
    valueSha,
  ];
}

/** Ordered presentations: exact prefix of read(1) then stage(2), count in [min, 2]. */
function parsePresentationList(
  value: unknown,
  min: 0 | 2,
): PresentationTuple[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > 2)
    return null;
  const s = slots(value, value.length);
  if (s === null) return null;
  const out: PresentationTuple[] = [];
  for (let i = 0; i < s.length; i += 1) {
    const p = parsePresentation(s[i]);
    if (p === null || p[0] !== i + 1) return null;
    out.push(p);
  }
  return out;
}

export function parseCandidate(value: unknown): CandidateTuple | null {
  const s = slots(value, 3);
  if (s === null) return null;
  const [title, paragraph, label] = s;
  if (
    !isScalarString(title, 1, 128, true) ||
    !isScalarString(paragraph, 1, 4096, true) ||
    !isScalarString(label, 1, 128, true)
  ) {
    return null;
  }
  return [title, paragraph, label];
}

export function parseTerminal(value: unknown): TerminalTuple | null {
  const s = slots(value, 4);
  if (s === null || s[0] !== TERMINAL_TAG) return null;
  const [, prepareSha, status, candidate] = s;
  if (!isSha256(prepareSha)) return null;
  if (
    status !== 'completed' &&
    status !== 'denied' &&
    status !== 'failed' &&
    status !== 'limit-reached' &&
    status !== 'uncertain'
  ) {
    return null;
  }
  let cand: CandidateTuple | null = null;
  if (status === 'completed') {
    cand = parseCandidate(candidate);
    if (cand === null) return null;
  } else if (candidate !== null) {
    return null;
  }
  return capped([TERMINAL_TAG, prepareSha, status, cand] as const, 8 * KIB);
}

export function parseObservations(value: unknown): ObservationsTuple | null {
  const s = slots(value, 5);
  if (s === null || s[0] !== OBSERVATIONS_TAG) return null;
  const scope = parseScopeTuple(s[1]);
  const [, , prepareSha, fence, list] = s;
  if (scope === null || !isSha256(prepareSha) || (fence !== 0 && fence !== 1))
    return null;
  const presentations = parsePresentationList(list, 0);
  if (presentations === null) return null;
  return capped(
    [OBSERVATIONS_TAG, scope, prepareSha, fence, presentations] as const,
    4 * KIB,
  );
}

export function parseDelivery(value: unknown): DeliveryTuple | null {
  const s = slots(value, 7);
  if (s === null || s[0] !== DELIVERY_TAG) return null;
  const scope = parseScopeTuple(s[1]);
  const [, , runId, deliveryId, prepareSha, terminalSha, observationsSha] = s;
  if (scope === null || !isNativeRunId(runId) || !isLocalId(deliveryId))
    return null;
  if (
    !isSha256(prepareSha) ||
    !isSha256(terminalSha) ||
    !isSha256(observationsSha)
  )
    return null;
  return capped(
    [
      DELIVERY_TAG,
      scope,
      runId,
      deliveryId,
      prepareSha,
      terminalSha,
      observationsSha,
    ] as const,
    4 * KIB,
  );
}

export function parseBody(value: unknown): BodyTuple | null {
  const s = slots(value, 6);
  if (s === null || s[0] !== BODY_TAG) return null;
  const scope = parseScopeTuple(s[1]);
  const [, , deliveryId, deliverySha] = s;
  const candidate = parseCandidate(s[4]);
  const presentations = parsePresentationList(s[5], 2);
  if (scope === null || candidate === null || presentations === null)
    return null;
  if (!isLocalId(deliveryId) || !isSha256(deliverySha)) return null;
  return capped(
    [
      BODY_TAG,
      scope,
      deliveryId,
      deliverySha,
      candidate,
      [presentations[0]!, presentations[1]!],
    ] as const,
    12 * KIB,
  );
}

export function parseSeal(value: unknown): SealTuple | null {
  const s = slots(value, 5);
  if (s === null || s[0] !== SEAL_TAG) return null;
  const scope = parseScopeTuple(s[1]);
  const [, , bodySha, stageReceiptId, fence] = s;
  if (
    scope === null ||
    !isSha256(bodySha) ||
    !isLocalId(stageReceiptId) ||
    fence !== 1
  )
    return null;
  return capped(
    [SEAL_TAG, scope, bodySha, stageReceiptId, 1] as const,
    2 * KIB,
  );
}

export function parseResult(value: unknown): ResultTuple | null {
  const s = slots(value, 8);
  if (s === null || s[0] !== RESULT_TAG || s[5] !== BODY_KIND) return null;
  const scope = parseScopeTuple(s[1]);
  const [, , runId, deliveryId, deliverySha, , bodySha, sealSha] = s;
  if (scope === null || !isNativeRunId(runId) || !isLocalId(deliveryId))
    return null;
  if (!isSha256(deliverySha) || !isSha256(bodySha) || !isSha256(sealSha))
    return null;
  return capped(
    [
      RESULT_TAG,
      scope,
      runId,
      deliveryId,
      deliverySha,
      BODY_KIND,
      bodySha,
      sealSha,
    ] as const,
    2 * KIB,
  );
}

export function parsePublication(value: unknown): PublicationTuple | null {
  const s = slots(value, 6);
  if (s === null || s[0] !== PUBLISHED_TAG) return null;
  const [, op, mission, resultSha, sceneId, seq] = s;
  if (
    !isLocalId(op) ||
    !isLocalId(mission) ||
    !isSha256(resultSha) ||
    !isLocalId(sceneId)
  )
    return null;
  if (!isInt(seq, 1, MAX_SEQUENCE + 1)) return null;
  return capped(
    [PUBLISHED_TAG, op, mission, resultSha, sceneId, seq] as const,
    512,
  );
}
