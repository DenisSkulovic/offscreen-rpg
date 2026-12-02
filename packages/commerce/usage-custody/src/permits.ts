import type { AttemptsPort, ReserveHandle } from './attempts.js';
import type {
  CustodyCode,
  NativeAttemptBinding,
  Result,
  ReservedAttempt,
  WireBinding,
} from './contracts.js';
import type { CustodyStore } from './storage.js';

const dispatchPermitBrand: unique symbol = Symbol(
  'offscreen.usage-custody.dispatch-permit',
);

export type DispatchPermit = Readonly<{
  readonly [dispatchPermitBrand]: true;
}>;

export type DispatchReceipt = Readonly<{
  operationId: string;
  attemptId: string;
  native: NativeAttemptBinding;
  wire: WireBinding;
  ordinal: number;
  dispatchAtMs: number;
  dispatchHash: string;
  platformRevision: number;
  grantRevision: number;
  planHash: string;
}>;

class LiveDispatchPermit implements DispatchPermit {
  readonly [dispatchPermitBrand] = true as const;
}

function refused<T = never>(code: CustodyCode): Result<T> {
  return { kind: 'refused', code };
}

function ok<T>(value: T): Result<T> {
  return { kind: 'ok', value };
}

function freezeWire(wire: WireBinding): WireBinding {
  return Object.freeze({ ...wire });
}

function freezeNative(native: NativeAttemptBinding): NativeAttemptBinding {
  return Object.freeze({ ...native });
}

function freezeDispatchReceipt(receipt: DispatchReceipt): DispatchReceipt {
  return Object.freeze({
    ...receipt,
    wire: freezeWire(receipt.wire),
    native: freezeNative(receipt.native),
  });
}

function wireExactMatch(left: WireBinding, right: WireBinding): boolean {
  return (
    left.wireHash === right.wireHash &&
    left.wireBytes === right.wireBytes &&
    left.phase === right.phase &&
    left.routeHash === right.routeHash
  );
}

const DISPATCH_HASH_PATTERN = /^[a-f0-9]{64}$/;

function attemptReceiptMatchesWire(
  receipt: DispatchReceipt,
  wire: WireBinding,
): boolean {
  if (!wireExactMatch(receipt.wire, wire)) {
    return false;
  }
  if (
    wire.wireHash !== receipt.wire.wireHash ||
    !DISPATCH_HASH_PATTERN.test(receipt.dispatchHash)
  ) {
    return false;
  }
  return (
    typeof receipt.attemptId === 'string' &&
    receipt.attemptId.length > 0 &&
    typeof receipt.operationId === 'string' &&
    receipt.operationId.length > 0 &&
    Number.isSafeInteger(receipt.ordinal) &&
    receipt.ordinal >= 1
  );
}

export type PermitsPort = Readonly<{
  consumePermit: (
    permit: DispatchPermit,
    wire: WireBinding,
  ) => Result<DispatchReceipt>;
}>;

export type PermitsLifecycleBridge = PermitsPort &
  Readonly<{
    takeReservationOnce: (
      handle: ReserveHandle,
    ) => Result<ReservedAttempt>;
    mintDispatchPermit: (receipt: DispatchReceipt) => DispatchPermit;
  }>;

export function createPermitsPort(
  store: CustodyStore,
  attempts: Pick<AttemptsPort, 'consumeReserveHandleOnce'>,
): PermitsLifecycleBridge {
  void store;
  const livePermits = new WeakMap<LiveDispatchPermit, DispatchReceipt>();

  return Object.freeze({
    takeReservationOnce(handle: ReserveHandle): Result<ReservedAttempt> {
      return attempts.consumeReserveHandleOnce(handle);
    },

    mintDispatchPermit(receipt: DispatchReceipt): DispatchPermit {
      if (!DISPATCH_HASH_PATTERN.test(receipt.dispatchHash)) {
        throw new Error('dispatch_hash_bounds');
      }
      const permit = new LiveDispatchPermit();
      livePermits.set(permit, freezeDispatchReceipt(receipt));
      return permit;
    },

    consumePermit(
      permit: DispatchPermit,
      wire: WireBinding,
    ): Result<DispatchReceipt> {
      if (!(permit instanceof LiveDispatchPermit)) {
        return refused('invalid-binding');
      }
      const receipt = livePermits.get(permit);
      if (receipt === undefined) {
        return refused('invalid-binding');
      }
      if (!attemptReceiptMatchesWire(receipt, wire)) {
        return refused('receipt-conflict');
      }
      livePermits.delete(permit);
      return ok(receipt);
    },
  });
}
