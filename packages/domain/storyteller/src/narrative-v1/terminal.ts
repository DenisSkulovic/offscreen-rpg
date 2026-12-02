// Delivery header binding (I1) and strict candidate shape (I2); CONSTRUCTION §1.2.2 and §4.
//
// Binding inspects only the two envelope shells and their scalar headers. The candidate and every
// observation field other than the two header IDs stay deferred caller values until a later phase
// captures them, so nothing here deep-walks unbound data.

import { readRecordShell, recordFramingBytes, snapshotPlain } from './capture.js';
import { parseCandidate, parseCommitment, NarrativeFault } from './contracts.js';
import type { Budget, PreparedNarrative, Sha256, Shell, UUID, WriterCandidateV1 } from './contracts.js';

const MAX_COMMITMENT_RAW_BYTES = 1024 * 1024;
const MAX_HEADER_BYTES = 1024;
const MAX_CANDIDATE_BYTES = 20 * 1024;

const SHA_PATTERN = /^[0-9a-f]{64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const DELIVERY_REQUIRED = ['status', 'prepareDigest', 'deliveryId'] as const;
const DELIVERY_OPTIONAL = ['candidate'] as const;
const OBSERVATION_REQUIRED = [
  'prepareDigest',
  'deliveryId',
  'scope',
  'view',
  'grants',
  'stageId',
  'stage',
  'laterSources',
  'artifactAliases',
] as const;
const STATUSES = ['completed', 'denied', 'failed', 'limit-reached', 'uncertain'] as const;

export type BoundDelivery = {
  prepareDigest: Sha256;
  deliveryId: UUID;
  candidate: unknown;
  observationShell: Shell;
  observationHeaderBytes: number;
};

function mismatch(): NarrativeFault {
  return new NarrativeFault('delivery-mismatch');
}

/** Charges one scalar header string (JSON bytes incl. quotes) against the envelope header budget. */
function chargeScalar(value: unknown, budget: Budget): string {
  if (typeof value !== 'string') throw mismatch();
  const captured = snapshotPlain(value, budget.remaining, 'delivery-mismatch', 'delivery-mismatch');
  budget.remaining -= captured.bytes;
  return captured.value as string;
}

function startHeaderBudget(shell: Shell): Budget {
  const remaining = MAX_HEADER_BYTES - recordFramingBytes(shell);
  if (remaining < 0) throw mismatch();
  return { remaining };
}

/**
 * I1. `prepared` is the recomputed preparation; the supplied commitment, delivery and observations
 * are untrusted. Returns the still-deferred own-data candidate value, not a validated candidate.
 */
export function validateDeliveryBinding(
  prepared: PreparedNarrative,
  commitment: unknown,
  delivery: unknown,
  observations: unknown,
): BoundDelivery {
  // Commitment: bounded detached capture, strict parse, then exact bytes and digest equality.
  const captured = snapshotPlain(
    commitment,
    MAX_COMMITMENT_RAW_BYTES,
    'delivery-mismatch',
    'delivery-mismatch',
  );
  const supplied = parseCommitment(captured.value);
  if (
    supplied.canonical !== prepared.commitment.canonical ||
    supplied.digest !== prepared.commitment.digest
  ) {
    throw mismatch();
  }

  // Shallow shells only; nested candidate/observation values remain untouched.
  const deliveryShell = readRecordShell(
    delivery,
    DELIVERY_REQUIRED,
    DELIVERY_OPTIONAL,
    'delivery-mismatch',
  );
  const observationShell = readRecordShell(
    observations,
    OBSERVATION_REQUIRED,
    [],
    'delivery-mismatch',
  );

  // Delivery header: framing plus status, digest and ID scalars, one 1 KiB charge.
  const deliveryBudget = startHeaderBudget(deliveryShell);
  const status = chargeScalar(deliveryShell['status'], deliveryBudget);
  const deliveryDigest = chargeScalar(deliveryShell['prepareDigest'], deliveryBudget);
  const deliveryId = chargeScalar(deliveryShell['deliveryId'], deliveryBudget);

  // Observation header: framing plus the same two scalars; other fields stay deferred.
  const observationBudget = startHeaderBudget(observationShell);
  const observationDigest = chargeScalar(observationShell['prepareDigest'], observationBudget);
  const observationId = chargeScalar(observationShell['deliveryId'], observationBudget);
  const observationHeaderBytes = MAX_HEADER_BYTES - observationBudget.remaining;

  if (!(STATUSES as readonly string[]).includes(status)) throw mismatch();
  if (!SHA_PATTERN.test(deliveryDigest) || !SHA_PATTERN.test(observationDigest)) throw mismatch();
  if (!UUID_PATTERN.test(deliveryId) || !UUID_PATTERN.test(observationId)) throw mismatch();

  const hasCandidate = Object.hasOwn(deliveryShell, 'candidate');
  if (status === 'completed' ? !hasCandidate : hasCandidate) throw mismatch();

  if (
    deliveryDigest !== prepared.commitment.digest ||
    observationDigest !== prepared.commitment.digest ||
    deliveryId !== observationId
  ) {
    throw mismatch();
  }

  // Valid matching non-success ends here; candidate and observations are never read.
  if (status !== 'completed') throw new NarrativeFault('non-success');

  return {
    prepareDigest: deliveryDigest,
    deliveryId,
    candidate: deliveryShell['candidate'],
    observationShell,
    observationHeaderBytes,
  };
}

/** I2. Snapshot only the candidate (depth 1, 20 KiB), then strict detached parse and duplicate checks. */
export function parseWriterCandidate(candidate: unknown): WriterCandidateV1 {
  const snapshot = snapshotPlain(
    candidate,
    MAX_CANDIDATE_BYTES,
    'malformed-proposal',
    'limit-exceeded',
    1,
  );
  return parseCandidate(snapshot.value);
}
