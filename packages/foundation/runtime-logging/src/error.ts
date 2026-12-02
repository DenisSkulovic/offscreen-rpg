import { types } from 'node:util';

export const RUNTIME_ERROR_KINDS = [
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'AbortError',
  'TimeoutError',
  'AggregateError',
  'DatabaseError',
  'DatabaseTransactionError',
  'RedisConnectFailed',
  'UnknownError',
] as const;

export type RuntimeErrorKind = (typeof RUNTIME_ERROR_KINDS)[number];

const RUNTIME_ERROR_KIND_SET = new Set<string>(RUNTIME_ERROR_KINDS);

export function normalizeRuntimeErrorKind(value: unknown): RuntimeErrorKind {
  if (typeof value !== 'string') {
    return 'UnknownError';
  }
  return RUNTIME_ERROR_KIND_SET.has(value) ? (value as RuntimeErrorKind) : 'UnknownError';
}

function prototypeErrorKind(error: object): RuntimeErrorKind | undefined {
  const proto = Object.getPrototypeOf(error);
  if (proto === TypeError.prototype) return 'TypeError';
  if (proto === RangeError.prototype) return 'RangeError';
  if (proto === SyntaxError.prototype) return 'SyntaxError';
  if (proto === ReferenceError.prototype) return 'ReferenceError';
  if (proto === AggregateError.prototype) return 'AggregateError';
  if (proto === Error.prototype) return 'Error';
  return undefined;
}

function ownDataString(
  object: object,
  key: string,
): string | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined) {
    return undefined;
  }
  if ('get' in descriptor && descriptor.get !== undefined) {
    return undefined;
  }
  const value = descriptor.value;
  return typeof value === 'string' ? value : undefined;
}

/** Maps a thrown value to the finite runtime error-kind vocabulary without reading secrets. */
export function classifyRuntimeError(error: unknown): RuntimeErrorKind {
  try {
    if (error === null || error === undefined) {
      return 'UnknownError';
    }
    const kind = typeof error;
    if (kind !== 'object' && kind !== 'function') {
      return 'UnknownError';
    }
    const object = error as object;
    if (types.isProxy(object)) {
      return 'UnknownError';
    }

    const nameDescriptor = Object.getOwnPropertyDescriptor(object, 'name');
    if (nameDescriptor !== undefined && nameDescriptor.get !== undefined) {
      return 'UnknownError';
    }

    const ownName = ownDataString(object, 'name');
    if (ownName !== undefined) {
      return normalizeRuntimeErrorKind(ownName);
    }

    if (types.isNativeError(object)) {
      const fromProto = prototypeErrorKind(object);
      if (fromProto !== undefined) {
        return fromProto;
      }
    }

    return 'UnknownError';
  } catch {
    return 'UnknownError';
  }
}