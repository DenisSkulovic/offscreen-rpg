import { createHash } from 'node:crypto';
import { types } from 'node:util';
import {
  MAX_HEADER_BYTES,
  MAX_LOGICAL_BYTES,
  MAX_TEXT_BYTES,
  RECORD_FORMAT,
  REF_FORMAT,
  TextVersioningError,
  type TextRevisionRef,
} from './model.js';

// Canonical lowercase UUID v4, or the RFC-variant v5-shaped form (legacy SHA-256-derived IDs are accepted as opaque).
const TEXT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[45][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

/** A fully decoded logical revision: exact record bytes, derived ref, parent ref and text. */
export type LogicalRevision = Readonly<{
  ref: TextRevisionRef;
  parent: TextRevisionRef | null;
  text: string;
  bytes: Buffer;
}>;

function fail(code: 'invalid-input' | 'too-large'): never {
  throw new TextVersioningError(code);
}

const corrupt = (): never => {
  throw new TextVersioningError('corrupt');
};

const sha256Hex = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** `isProxy` first, then native brands and exotic prototypes; no user code is reachable from any check. */
function rejectProxyAndNativeBrands(value: object): void {
  if (
    types.isProxy(value) ||
    types.isMap(value) ||
    types.isSet(value) ||
    types.isWeakMap(value) ||
    types.isWeakSet(value) ||
    types.isDate(value) ||
    types.isRegExp(value) ||
    types.isPromise(value) ||
    types.isBoxedPrimitive(value) ||
    types.isAnyArrayBuffer(value) ||
    types.isArrayBufferView(value) ||
    types.isNativeError(value) ||
    types.isArgumentsObject(value) ||
    types.isMapIterator(value) ||
    types.isSetIterator(value) ||
    types.isGeneratorObject(value) ||
    types.isModuleNamespaceObject(value) ||
    types.isExternal(value) ||
    Array.isArray(value)
  ) {
    fail('invalid-input');
  }
}

function dataValue(descriptor: PropertyDescriptor | undefined): unknown {
  if (
    descriptor === undefined ||
    Object.hasOwn(descriptor, 'get') ||
    Object.hasOwn(descriptor, 'set') ||
    !Object.hasOwn(descriptor, 'value') ||
    descriptor.enumerable !== true
  ) {
    return fail('invalid-input');
  }
  return descriptor.value;
}

export function validTextId(value: unknown): string {
  if (typeof value !== 'string' || !TEXT_ID.test(value)) return fail('invalid-input');
  return value;
}

function validGeneration(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return fail('invalid-input');
  return value;
}

function validRevisionId(value: unknown): string {
  if (typeof value !== 'string' || !SHA256_HEX.test(value)) return fail('invalid-input');
  return value;
}

const REF_FIELDS = ['format', 'textId', 'generation', 'revisionId'] as const;

/**
 * Synchronously copy a caller ref: exactly four own enumerable data properties, no accessor executed,
 * no proxy trap reachable, no exotic prototype or native brand. Never retains the caller's object.
 */
export function captureRef(value: unknown): TextRevisionRef {
  if (typeof value !== 'object' || value === null) return fail('invalid-input');
  rejectProxyAndNativeBrands(value);
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return fail('invalid-input');
  const keys = Reflect.ownKeys(value);
  if (keys.length !== REF_FIELDS.length) return fail('invalid-input');
  const descriptors = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>;
  const read = (name: (typeof REF_FIELDS)[number]): unknown => {
    if (!keys.includes(name)) return fail('invalid-input');
    return dataValue(descriptors[name]);
  };
  if (read('format') !== REF_FORMAT) return fail('invalid-input');
  return {
    format: REF_FORMAT,
    textId: validTextId(read('textId')),
    generation: validGeneration(read('generation')),
    revisionId: validRevisionId(read('revisionId')),
  };
}

export function sameRef(a: TextRevisionRef, b: TextRevisionRef): boolean {
  return a.textId === b.textId && a.generation === b.generation && a.revisionId === b.revisionId;
}

export const copyRef = (ref: TextRevisionRef): TextRevisionRef => ({
  format: REF_FORMAT,
  textId: ref.textId,
  generation: ref.generation,
  revisionId: ref.revisionId,
});

/**
 * Accept caller text: a primitive string, bounded before any scan, well formed (lone surrogates are
 * refused, never replaced) and at most 524288 UTF-8 bytes. No trimming or normalization.
 */
export function captureText(value: unknown): string {
  if (typeof value !== 'string') return fail('invalid-input');
  if (value.length > MAX_TEXT_BYTES) return fail('too-large');
  if (!value.isWellFormed()) return fail('invalid-input');
  if (Buffer.byteLength(value, 'utf8') > MAX_TEXT_BYTES) return fail('too-large');
  return value;
}

function headerFor(textId: string, generation: number, parentRevisionId: string | null): string {
  return JSON.stringify([RECORD_FORMAT, textId, generation, parentRevisionId]);
}

/** Encode one revision: ASCII header, one LF, exact UTF-8 body. The revision ID is SHA-256 of the whole record. */
export function encodeRevision(
  textId: string,
  generation: number,
  parent: TextRevisionRef | null,
  text: string,
): LogicalRevision {
  const id = validTextId(textId);
  const gen = validGeneration(generation);
  if ((gen === 1) !== (parent === null)) return fail('invalid-input');
  if (parent !== null && (parent.textId !== id || parent.generation !== gen - 1)) return fail('invalid-input');
  const body = captureText(text);
  const bytes = Buffer.concat([
    Buffer.from(`${headerFor(id, gen, parent?.revisionId ?? null)}\n`, 'ascii'),
    Buffer.from(body, 'utf8'),
  ]);
  if (bytes.length > MAX_LOGICAL_BYTES) return fail('too-large');
  return {
    ref: { format: REF_FORMAT, textId: id, generation: gen, revisionId: sha256Hex(bytes) },
    parent: parent === null ? null : copyRef(parent),
    text: body,
    bytes,
  };
}

/**
 * Decode and verify stored logical bytes. The header is searched only within its bound, must be strict
 * ASCII that re-encodes exactly, and the body must be valid UTF-8 (a BOM is preserved). When `expected`
 * is given the whole-record SHA-256 and tuple must match it. Any fault is `corrupt`.
 */
export function decodeRevision(bytes: Uint8Array, expected?: TextRevisionRef): LogicalRevision {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_LOGICAL_BYTES) return corrupt();
    const input = Buffer.from(bytes);
    const lf = input.subarray(0, MAX_HEADER_BYTES + 1).indexOf(0x0a);
    if (lf < 1) return corrupt();
    const headerBytes = input.subarray(0, lf);
    for (const byte of headerBytes) if (byte < 0x20 || byte > 0x7e) return corrupt();
    const header: unknown = JSON.parse(headerBytes.toString('ascii'));
    if (!Array.isArray(header) || header.length !== 4 || header[0] !== RECORD_FORMAT) return corrupt();
    const textId = header[1] as unknown;
    const generation = header[2] as unknown;
    const parentId = header[3] as unknown;
    if (typeof textId !== 'string' || !TEXT_ID.test(textId)) return corrupt();
    if (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1) return corrupt();
    if (generation === 1 ? parentId !== null : typeof parentId !== 'string' || !SHA256_HEX.test(parentId)) {
      return corrupt();
    }
    if (headerFor(textId, generation, parentId as string | null) !== headerBytes.toString('ascii')) return corrupt();
    const body = input.subarray(lf + 1);
    if (body.length > MAX_TEXT_BYTES) return corrupt();
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
    const ref: TextRevisionRef = { format: REF_FORMAT, textId, generation, revisionId: sha256Hex(input) };
    if (expected !== undefined && !sameRef(ref, expected)) return corrupt();
    const parent: TextRevisionRef | null =
      generation === 1
        ? null
        : { format: REF_FORMAT, textId, generation: generation - 1, revisionId: parentId as string };
    return { ref, parent, text, bytes: input };
  } catch {
    return corrupt();
  }
}
