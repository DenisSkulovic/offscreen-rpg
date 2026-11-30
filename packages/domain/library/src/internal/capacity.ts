import { TextEncoder } from 'node:util';
import type { UUID } from '../contracts/identity.js';
import { LibraryError } from '../server/capture.js';
import {
  type BudgetChargeInput,
  budgetCharge,
  type OperationReservationInput,
  originalOperationReservation,
} from '../server/identity-codec.js';

const textEncoder = new TextEncoder();

export const MUTATION_CANONICAL_UTF8_CAP = 128 * 1024;
export const PASSAGE_PREPARATION_CANONICAL_UTF8_CAP = 512 * 1024;
export const OPENING_REFERENCE_ORIGINAL_AGGREGATE_UTF8_CAP = Math.floor(1.5 * 1024 * 1024);
export const BUDGET_BINDING_CANONICAL_UTF8_CAP = 3 * 1024;
export const BUDGET_CHARGE_LOGICAL_ROW_UTF8_CAP = 4 * 1024;

export const MAX_OPENING_KEYS = 4;
export const MAX_OPERATION_KEYS = 12;
export const MAX_REFERENCE_KEYS = 4;
export const MAX_WRITE_UNITS = 1024;
export const MAX_CHARGED_BYTES = 256n * 1024n * 1024n;

export const CHARGE_UNITS: Readonly<Record<BudgetChargeInput['kind'], number>> = {
  opening: 32,
  reference: 32,
  operation: 33,
};

export const CHARGE_BYTES: Readonly<Record<BudgetChargeInput['kind'], bigint>> = {
  opening: 8388608n,
  reference: 8388608n,
  operation: 16777216n,
};

export type ChargeKind = BudgetChargeInput['kind'];

export type StoredCharge = Readonly<{
  budgetId: string;
  kind: ChargeKind;
  logicalKey: string;
  canonical: string;
  digest: string;
  units: number;
  chargedBytes: string;
}>;

export type BudgetPartition = Readonly<{
  budgetId: string;
  charges: ReadonlyMap<string, StoredCharge>;
  openingKeyCount: number;
  referenceKeyCount: number;
  operationKeyCount: number;
  totalUnits: number;
  totalChargedBytes: bigint;
}>;

export type ReserveGroupResult = Readonly<{
  partition: BudgetPartition;
  incremented: boolean;
}>;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function assertUtf8Cap(value: string, cap: number): void {
  if (utf8ByteLength(value) > cap) {
    throw new LibraryError('limit-exceeded');
  }
}

export function assertMutationCanonicalUtf8Bound(canonical: string): void {
  assertUtf8Cap(canonical, MUTATION_CANONICAL_UTF8_CAP);
}

export function assertPassagePreparationCanonicalUtf8Bound(canonical: string): void {
  assertUtf8Cap(canonical, PASSAGE_PREPARATION_CANONICAL_UTF8_CAP);
}

export function assertOpeningReferenceOriginalAggregateUtf8Bound(canonical: string): void {
  assertUtf8Cap(canonical, OPENING_REFERENCE_ORIGINAL_AGGREGATE_UTF8_CAP);
}

export function assertBudgetChargeRowBound(
  bindingCanonical: string,
  logicalFullRowUtf8Bytes: number,
): void {
  assertUtf8Cap(bindingCanonical, BUDGET_BINDING_CANONICAL_UTF8_CAP);
  if (logicalFullRowUtf8Bytes > BUDGET_CHARGE_LOGICAL_ROW_UTF8_CAP) {
    throw new LibraryError('limit-exceeded');
  }
}

export function createBudgetPartition(budgetId: string): BudgetPartition {
  return {
    budgetId,
    charges: new Map(),
    openingKeyCount: 0,
    referenceKeyCount: 0,
    operationKeyCount: 0,
    totalUnits: 0,
    totalChargedBytes: 0n,
  };
}

function chargeKey(kind: ChargeKind, logicalKey: string): string {
  return `${kind}:${logicalKey}`;
}

function chargedBytesValue(chargedBytes: string): bigint {
  if (!/^[0-9]+$/.test(chargedBytes)) {
    throw new LibraryError('invalid-input');
  }
  return BigInt(chargedBytes);
}

export function storedChargeFromInput(input: BudgetChargeInput): StoredCharge {
  const units = CHARGE_UNITS[input.kind];
  const bytes = CHARGE_BYTES[input.kind];
  if (input.units !== units || chargedBytesValue(input.chargedBytes) !== bytes) {
    throw new LibraryError('invalid-input');
  }
  const commitment = budgetCharge(input);
  return {
    budgetId: input.budgetId,
    kind: input.kind,
    logicalKey: input.logicalKey,
    canonical: commitment.canonical,
    digest: commitment.digest,
    units: input.units,
    chargedBytes: input.chargedBytes,
  };
}

function chargesMatch(existing: StoredCharge, proposed: StoredCharge): boolean {
  return (
    existing.canonical === proposed.canonical &&
    existing.digest === proposed.digest &&
    existing.units === proposed.units &&
    existing.chargedBytes === proposed.chargedBytes
  );
}

type KeyCounterField = 'openingKeyCount' | 'referenceKeyCount' | 'operationKeyCount';

function keyCounterField(kind: ChargeKind): KeyCounterField {
  switch (kind) {
    case 'opening':
      return 'openingKeyCount';
    case 'reference':
      return 'referenceKeyCount';
    case 'operation':
      return 'operationKeyCount';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function maxKeysForKind(kind: ChargeKind): number {
  switch (kind) {
    case 'opening':
      return MAX_OPENING_KEYS;
    case 'reference':
      return MAX_REFERENCE_KEYS;
    case 'operation':
      return MAX_OPERATION_KEYS;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function prospectiveNewKeys(
  partition: BudgetPartition,
  proposed: readonly StoredCharge[],
): Readonly<{
  opening: number;
  reference: number;
  operation: number;
  units: number;
  bytes: bigint;
}> {
  let opening = 0;
  let reference = 0;
  let operation = 0;
  let units = 0;
  let bytes = 0n;
  for (const charge of proposed) {
    if (charge.budgetId !== partition.budgetId) {
      throw new LibraryError('invalid-input');
    }
    const key = chargeKey(charge.kind, charge.logicalKey);
    if (partition.charges.has(key)) {
      continue;
    }
    if (charge.kind === 'opening') opening += 1;
    if (charge.kind === 'reference') reference += 1;
    if (charge.kind === 'operation') operation += 1;
    units += charge.units;
    bytes += chargedBytesValue(charge.chargedBytes);
  }
  return { opening, reference, operation, units, bytes };
}

function assertWithinCaps(partition: BudgetPartition, proposed: readonly StoredCharge[]): void {
  const delta = prospectiveNewKeys(partition, proposed);
  if (partition.openingKeyCount + delta.opening > MAX_OPENING_KEYS) {
    throw new LibraryError('not-eligible');
  }
  if (partition.referenceKeyCount + delta.reference > MAX_REFERENCE_KEYS) {
    throw new LibraryError('not-eligible');
  }
  if (partition.operationKeyCount + delta.operation > MAX_OPERATION_KEYS) {
    throw new LibraryError('not-eligible');
  }
  if (partition.totalUnits + delta.units > MAX_WRITE_UNITS) {
    throw new LibraryError('not-eligible');
  }
  if (partition.totalChargedBytes + delta.bytes > MAX_CHARGED_BYTES) {
    throw new LibraryError('not-eligible');
  }
}

function classifyCharges(
  partition: BudgetPartition,
  proposed: readonly StoredCharge[],
): Readonly<{
  conflicts: boolean;
  allReplay: boolean;
  hasNew: boolean;
}> {
  let conflicts = false;
  let allReplay = proposed.length > 0;
  let hasNew = false;
  for (const charge of proposed) {
    const key = chargeKey(charge.kind, charge.logicalKey);
    const existing = partition.charges.get(key);
    if (existing === undefined) {
      allReplay = false;
      hasNew = true;
      continue;
    }
    if (!chargesMatch(existing, charge)) {
      conflicts = true;
      allReplay = false;
    }
  }
  return { conflicts, allReplay: allReplay && !conflicts, hasNew };
}

function applyCharges(partition: BudgetPartition, proposed: readonly StoredCharge[]): BudgetPartition {
  const charges = new Map(partition.charges);
  let openingKeyCount = partition.openingKeyCount;
  let referenceKeyCount = partition.referenceKeyCount;
  let operationKeyCount = partition.operationKeyCount;
  let totalUnits = partition.totalUnits;
  let totalChargedBytes = partition.totalChargedBytes;

  for (const charge of proposed) {
    const key = chargeKey(charge.kind, charge.logicalKey);
    if (charges.has(key)) {
      continue;
    }
    charges.set(key, charge);
    const field = keyCounterField(charge.kind);
    if (field === 'openingKeyCount') openingKeyCount += 1;
    if (field === 'referenceKeyCount') referenceKeyCount += 1;
    if (field === 'operationKeyCount') operationKeyCount += 1;
    totalUnits += charge.units;
    totalChargedBytes += chargedBytesValue(charge.chargedBytes);
  }

  return {
    budgetId: partition.budgetId,
    charges,
    openingKeyCount,
    referenceKeyCount,
    operationKeyCount,
    totalUnits,
    totalChargedBytes,
  };
}

function reserveChargeGroup(
  partition: BudgetPartition,
  proposed: readonly StoredCharge[],
): ReserveGroupResult {
  if (proposed.length === 0) {
    throw new LibraryError('invalid-input');
  }

  const classification = classifyCharges(partition, proposed);
  if (classification.conflicts) {
    throw new LibraryError('conflict');
  }
  if (classification.allReplay) {
    return { partition, incremented: false };
  }

  assertWithinCaps(partition, proposed);
  return {
    partition: applyCharges(partition, proposed),
    incremented: classification.hasNew,
  };
}

export function reserveOpeningChargeGroup(
  partition: BudgetPartition,
  openingCharge: StoredCharge,
  operationCharge: StoredCharge,
): ReserveGroupResult {
  if (openingCharge.kind !== 'opening' || operationCharge.kind !== 'operation') {
    throw new LibraryError('invalid-input');
  }
  return reserveChargeGroup(partition, [openingCharge, operationCharge]);
}

export function reserveReferenceCharge(
  partition: BudgetPartition,
  referenceCharge: StoredCharge,
): ReserveGroupResult {
  if (referenceCharge.kind !== 'reference') {
    throw new LibraryError('invalid-input');
  }
  return reserveChargeGroup(partition, [referenceCharge]);
}

export function reserveContinuationOperationCharge(
  partition: BudgetPartition,
  operationCharge: StoredCharge,
): ReserveGroupResult {
  if (operationCharge.kind !== 'operation') {
    throw new LibraryError('invalid-input');
  }
  return reserveChargeGroup(partition, [operationCharge]);
}

export function verifyOpeningAdmissionOperationCharge(
  partition: BudgetPartition,
  expectedOperationCharge: StoredCharge,
): void {
  if (expectedOperationCharge.kind !== 'operation') {
    throw new LibraryError('invalid-input');
  }
  const key = chargeKey('operation', expectedOperationCharge.logicalKey);
  const existing = partition.charges.get(key);
  if (existing === undefined) {
    throw new LibraryError('corrupt');
  }
  if (!chargesMatch(existing, expectedOperationCharge)) {
    throw new LibraryError('conflict');
  }
}

export function buildOpeningOperationCharge(
  reservation: OperationReservationInput,
  operationLogicalKey: UUID,
): StoredCharge {
  const operationReservation = originalOperationReservation(reservation);
  return storedChargeFromInput({
    budgetId: reservation.budgetId,
    kind: 'operation',
    logicalKey: operationLogicalKey,
    authorityTuple: JSON.parse(operationReservation.canonical) as unknown[],
    units: CHARGE_UNITS.operation,
    chargedBytes: CHARGE_BYTES.operation.toString(),
  });
}

export { originalOperationReservation, budgetCharge };