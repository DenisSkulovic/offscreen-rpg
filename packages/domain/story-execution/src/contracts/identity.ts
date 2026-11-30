/**
 * Portable identity classes and scalar predicates (CONTRACT section 2).
 * Pure: no Node imports, no digest computation, no normalization or minting.
 */

declare const brand: unique symbol;
type Brand<T, N extends string> = T & { readonly [brand]: N };

/** Locally allocated fixture ID: canonical lowercase UUIDv4. */
export type LocalId = Brand<string, 'LocalId'>;
/** Alias used by the fixture ABI: `UUID` means the local class. */
export type UUID = LocalId;
/** Externally issued namespace ID: lowercase 8-4-4-4-12 hex, non-nil, any version/variant. */
export type NativeNamespaceId = Brand<string, 'NativeNamespaceId'>;
/** Externally issued Run ID: same shape class as the namespace ID, distinct brand. */
export type NativeRunId = Brand<string, 'NativeRunId'>;
/** Lowercase 64-hex SHA-256 text. */
export type Sha256 = Brand<string, 'Sha256'>;

export const FIXTURE_QUEUE = 'story-execution-fixture-e1-v1';
export const FIXTURE_WORKFLOW_TYPE = 'storyExecutionFixtureV1';
export const FIXTURE_WORKFLOW_ID_PREFIX = 'story-execution-fixture-e1-';

const LOCAL_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NATIVE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NIL_ID = '00000000-0000-0000-0000-000000000000';
const SHA256 = /^[0-9a-f]{64}$/;

export function isLocalId(value: unknown): value is LocalId {
  return typeof value === 'string' && LOCAL_ID.test(value);
}

function isNativeShape(value: unknown): value is string {
  return typeof value === 'string' && NATIVE_ID.test(value) && value !== NIL_ID;
}

export function isNativeNamespaceId(
  value: unknown,
): value is NativeNamespaceId {
  return isNativeShape(value);
}

export function isNativeRunId(value: unknown): value is NativeRunId {
  return isNativeShape(value);
}

export function isSha256(value: unknown): value is Sha256 {
  return typeof value === 'string' && SHA256.test(value);
}

const encoder = new TextEncoder();

/** UTF-8 byte length of a well-formed string; null when it contains a lone surrogate. */
export function utf8ByteLength(value: string): number | null {
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (d < 0xdc00 || d > 0xdfff) return null;
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return null;
    }
  }
  return encoder.encode(value).length;
}

/**
 * Scalar string with UTF-8 byte bounds [minBytes, maxBytes]; refuses lone surrogates
 * and, unless `allowNul`, any NUL.
 */
export function isScalarString(
  value: unknown,
  minBytes: number,
  maxBytes: number,
  allowNul = false,
): value is string {
  if (typeof value !== 'string') return false;
  if (!allowNul && value.includes('\u0000')) return false;
  const n = utf8ByteLength(value);
  return n !== null && n >= minBytes && n <= maxBytes;
}

/** `ownerId`: opaque NUL-free scalar string, 1..128 UTF-8 bytes. */
export function isOwnerId(value: unknown): value is string {
  return isScalarString(value, 1, 128);
}

/** Fixed mission-derived Workflow ID; the ID is not a native UUID. */
export function workflowIdForMission(missionId: LocalId): string {
  if (!isLocalId(missionId))
    throw new TypeError('missionId must be a local UUIDv4');
  return `${FIXTURE_WORKFLOW_ID_PREFIX}${missionId}`;
}
