import { createHash } from 'node:crypto';

export const MAX_CANONICAL_JSON_BYTES = 256 * 1024;
export const MAX_FACT_OR_RESULT_JSON_BYTES = 16 * 1024;
export const MAX_STATIC_CODE_BYTES = 8 * 1024;

export const PG_BIGINT_MAX = 9_223_372_036_854_775_807n;
export const PG_BIGINT_MIN = -9_223_372_036_854_775_808n;
export const MAX_SAFE_JS_INTEGER = 9_007_199_254_740_991;

const MAX_WALK_DEPTH = 96;

export class EncodingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EncodingError';
  }
}

function fail(message: string): never {
  throw new EncodingError(message);
}

function compareUtf16Keys(left: string, right: string): number {
  const len = Math.min(left.length, right.length);
  for (let index = 0; index < len; index += 1) {
    const leftUnit = left.charCodeAt(index);
    const rightUnit = right.charCodeAt(index);
    if (leftUnit !== rightUnit) {
      return leftUnit - rightUnit;
    }
  }
  return left.length - right.length;
}

function ownDataValue(object: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
    fail('non-plain data property');
  }
  return descriptor.value;
}

function isJsonValue(value: unknown): value is JsonEncodable {
  if (value === null) {
    return true;
  }
  const kind = typeof value;
  if (
    kind === 'string' ||
    kind === 'boolean' ||
    kind === 'number' ||
    kind === 'bigint'
  ) {
    return true;
  }
  if (kind === 'object') {
    return Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype;
  }
  return false;
}

export type JsonEncodable =
  | null
  | boolean
  | number
  | bigint
  | string
  | JsonEncodable[]
  | { readonly [key: string]: JsonEncodable };

function walkCanonical(
  value: unknown,
  depth: number,
  parts: string[],
  bytes: { count: number },
  seen: WeakSet<object>,
): void {
  if (depth > MAX_WALK_DEPTH) {
    fail('depth exceeded');
  }
  if (value === null) {
    appendAscii(parts, bytes, 'null');
    return;
  }
  switch (typeof value) {
    case 'boolean':
      appendAscii(parts, bytes, value ? 'true' : 'false');
      return;
    case 'number':
      if (!Number.isFinite(value)) {
        fail('non-finite number');
      }
      appendAscii(parts, bytes, String(value === 0 ? 0 : value));
      return;
    case 'bigint':
      appendAscii(parts, bytes, canonicalUnsignedDecimal(value));
      return;
    case 'string':
      appendJsonString(parts, bytes, value);
      return;
    case 'object':
      break;
    default:
      fail('unsupported type');
  }
  if (Array.isArray(value)) {
    appendAscii(parts, bytes, '[');
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) {
        appendAscii(parts, bytes, ',');
      }
      walkCanonical(ownDataValue(value, String(index)), depth + 1, parts, bytes, seen);
    }
    appendAscii(parts, bytes, ']');
    return;
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    fail('non-plain object');
  }
  if (seen.has(value)) {
    fail('cycle');
  }
  seen.add(value);
  const keys = Object.keys(value).sort(compareUtf16Keys);
  appendAscii(parts, bytes, '{');
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index] as string;
    if (index > 0) {
      appendAscii(parts, bytes, ',');
    }
    appendJsonString(parts, bytes, key);
    appendAscii(parts, bytes, ':');
    walkCanonical(ownDataValue(value, key), depth + 1, parts, bytes, seen);
  }
  appendAscii(parts, bytes, '}');
}

function appendAscii(
  parts: string[],
  bytes: { count: number },
  fragment: string,
): void {
  const next = bytes.count + Buffer.byteLength(fragment, 'utf8');
  if (next > MAX_CANONICAL_JSON_BYTES) {
    fail('canonical json too large');
  }
  bytes.count = next;
  parts.push(fragment);
}

function appendJsonString(
  parts: string[],
  bytes: { count: number },
  value: string,
): void {
  const encoded = JSON.stringify(value);
  const next = bytes.count + Buffer.byteLength(encoded, 'utf8');
  if (next > MAX_CANONICAL_JSON_BYTES) {
    fail('canonical json too large');
  }
  bytes.count = next;
  parts.push(encoded);
}

export function canonicalJsonUtf8(value: unknown): Buffer {
  const parts: string[] = [];
  const bytes = { count: 0 };
  const seen = new WeakSet<object>();
  walkCanonical(value, 0, parts, bytes, seen);
  return Buffer.from(parts.join(''), 'utf8');
}

export function canonicalJsonString(value: unknown): string {
  return canonicalJsonUtf8(value).toString('utf8');
}

export function sha256LowerHex(value: string | Uint8Array | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function sha256CanonicalJson(value: unknown): string {
  return sha256LowerHex(canonicalJsonUtf8(value));
}

export function assertJsonEncodable(value: unknown): asserts value is JsonEncodable {
  if (!isJsonValue(value)) {
    fail('invalid json encodable');
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      assertJsonEncodable(ownDataValue(value, String(index)));
    }
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      assertJsonEncodable(ownDataValue(value, key));
    }
  }
}

export function canonicalUnsignedDecimal(value: bigint): string {
  if (value < 0n) {
    fail('negative bigint');
  }
  if (value > PG_BIGINT_MAX) {
    fail('bigint above representable range');
  }
  return value.toString(10);
}

export function parseCanonicalUnsignedDecimal(value: string): bigint {
  if (!/^\d+$/.test(value)) {
    fail('invalid unsigned decimal');
  }
  const parsed = BigInt(value);
  if (parsed > PG_BIGINT_MAX) {
    fail('decimal above representable range');
  }
  return parsed;
}

export function assertSafeNonNegativeInteger(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0 || value > MAX_SAFE_JS_INTEGER) {
    fail(`unsafe integer for ${field}`);
  }
}

export function checkedAddBigint(left: bigint, right: bigint, field: string): bigint {
  const sum = left + right;
  if (sum < left || sum > PG_BIGINT_MAX || sum < PG_BIGINT_MIN) {
    fail(`bigint overflow for ${field}`);
  }
  return sum;
}

export function checkedSubBigint(left: bigint, right: bigint, field: string): bigint {
  const diff = left - right;
  if (diff > left || diff < PG_BIGINT_MIN) {
    fail(`bigint underflow for ${field}`);
  }
  return diff;
}

export function metricVectorToBigint(vector: Readonly<Record<string, string>>): Record<
  string,
  bigint
> {
  const output: Record<string, bigint> = {};
  for (const [key, value] of Object.entries(vector)) {
    output[key] = parseCanonicalUnsignedDecimal(value);
  }
  return output;
}
