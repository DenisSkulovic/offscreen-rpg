import { types } from 'node:util';

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export type RevisionRef = Readonly<{
  documentId: string;
  revisionId: string;
  generation: number;
}>;

export type Content =
  | Readonly<{ kind: 'markdown'; body: string }>
  | Readonly<{ kind: 'json'; schemaId: string; data: JsonValue }>;

export type RevisionRecord = Readonly<{
  format: 'offscreen.document-revision.v1';
  documentId: string;
  generation: number;
  parent: RevisionRef | null;
  content: Content;
}>;

export type DocumentVersioningErrorCode =
  | 'invalid-input'
  | 'too-large'
  | 'parent-mismatch'
  | 'incompatible-content'
  | 'missing'
  | 'identity-conflict'
  | 'corrupt'
  | 'busy'
  | 'unavailable';

const ERROR_MESSAGES: Readonly<Record<DocumentVersioningErrorCode, string>> = {
  'invalid-input': 'Document versioning input is invalid.',
  'too-large': 'Document versioning input exceeds a size limit.',
  'parent-mismatch': 'Document versioning parent does not match.',
  'incompatible-content': 'Document versioning content is incompatible.',
  missing: 'Document versioning revision is missing.',
  'identity-conflict': 'Document versioning identity conflicts with an existing revision.',
  corrupt: 'Document versioning stored data is corrupt.',
  busy: 'Document versioning is busy.',
  unavailable: 'Document versioning storage is unavailable.',
};

export class DocumentVersioningError extends Error {
  readonly code: DocumentVersioningErrorCode;

  constructor(code: DocumentVersioningErrorCode) {
    super(ERROR_MESSAGES[code]);
    this.name = 'DocumentVersioningError';
    this.code = code;
  }
}

// Contract section 3 limits.
export const MAX_LOGICAL_RECORD_BYTES = 1_048_576;
export const MAX_MARKDOWN_UTF8_BYTES = 524_288;
export const MAX_JSON_DEPTH = 64;
export const MAX_JSON_NODES_PLUS_KEYS = 100_000;
export const RECORD_FORMAT = 'offscreen.document-revision.v1' as const;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const SCHEMA_ID = /^[a-z0-9.-]+\.v[1-9][0-9]*$/;

function fail(code: DocumentVersioningErrorCode): never {
  throw new DocumentVersioningError(code);
}

/**
 * Escaped canonical JSON UTF-8 byte length of a string including both quotes.
 * Throws invalid-input on lone surrogates and too-large once the count exceeds `limit`.
 */
export function escapedJsonStringBytes(s: string, limit: number): number {
  if (s.length + 2 > limit) fail('too-large');
  let bytes = 2;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x20) {
      bytes += c === 8 || c === 9 || c === 10 || c === 12 || c === 13 ? 2 : 6;
    } else if (c === 0x22 || c === 0x5c) {
      bytes += 2;
    } else if (c < 0x80) {
      bytes += 1;
    } else if (c < 0x800) {
      bytes += 2;
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) fail('invalid-input');
      bytes += 4;
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      fail('invalid-input');
    } else {
      bytes += 3;
    }
    if (bytes > limit) fail('too-large');
  }
  return bytes;
}

function rawUtf8Bytes(s: string, limit: number): number {
  if (s.length > limit) fail('too-large');
  let bytes = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      bytes += 1;
    } else if (c < 0x800) {
      bytes += 2;
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) fail('invalid-input');
      bytes += 4;
      i += 1;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      fail('invalid-input');
    } else {
      bytes += 3;
    }
    if (bytes > limit) fail('too-large');
  }
  return bytes;
}

class Budget {
  bytes: number;
  nodes = 0;

  constructor(initialBytes: number) {
    this.bytes = 0;
    this.addBytes(initialBytes);
  }

  addBytes(n: number): void {
    this.bytes += n;
    if (this.bytes > MAX_LOGICAL_RECORD_BYTES) fail('too-large');
  }

  addNodes(n: number): void {
    this.nodes += n;
    if (this.nodes > MAX_JSON_NODES_PLUS_KEYS) fail('too-large');
  }

  remainingBytes(): number {
    return MAX_LOGICAL_RECORD_BYTES - this.bytes;
  }
}

/** isProxy first, then the fixed H01 short-circuit OR. No user code is reachable from either. */
function rejectProxyAndNativeBrands(value: object): void {
  if (types.isProxy(value)) fail('invalid-input');
  if (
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
    types.isExternal(value)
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

/** Snapshot of own enumerable string data properties of an already classified non-array object. */
function ownEntries(
  value: object,
  maxKeys: number,
  overflow: DocumentVersioningErrorCode,
): Array<[string, unknown]> {
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) fail('invalid-input');
  const keys = Reflect.ownKeys(value);
  if (keys.length > maxKeys) fail(overflow);
  const descriptors = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>;
  const entries: Array<[string, unknown]> = [];
  for (const key of keys) {
    if (typeof key !== 'string') fail('invalid-input');
    entries.push([key, dataValue(descriptors[key])]);
  }
  return entries;
}

/** Capture a DTO wrapper with exactly the named own fields; returns raw values in `names` order. */
function readExact(value: unknown, names: readonly string[]): unknown[] {
  if (typeof value !== 'object' || value === null) return fail('invalid-input');
  rejectProxyAndNativeBrands(value);
  if (Array.isArray(value)) fail('invalid-input');
  const entries = ownEntries(value, names.length, 'invalid-input');
  if (entries.length !== names.length) fail('invalid-input');
  const out: unknown[] = [];
  for (const name of names) {
    const entry = entries.find(([key]) => key === name);
    if (entry === undefined) return fail('invalid-input');
    out.push(entry[1]);
  }
  return out;
}

function validUuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID_V4.test(value)) return fail('invalid-input');
  return value;
}

function validDigest(value: unknown): string {
  if (typeof value !== 'string' || !SHA256_HEX.test(value)) return fail('invalid-input');
  return value;
}

function validGeneration(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return fail('invalid-input');
  return value;
}

function validSchemaId(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 120 || !SCHEMA_ID.test(value)) {
    return fail('invalid-input');
  }
  return value;
}

function nullObject(): { [key: string]: JsonValue } {
  return Object.create(null) as { [key: string]: JsonValue };
}

function captureJson(value: unknown, depth: number, path: WeakSet<object>, budget: Budget): JsonValue {
  budget.addNodes(1);
  if (value === null) {
    budget.addBytes(4);
    return null;
  }
  switch (typeof value) {
    case 'boolean':
      budget.addBytes(value ? 4 : 5);
      return value;
    case 'number': {
      if (!Number.isFinite(value)) return fail('invalid-input');
      if (Number.isInteger(value) && !Number.isSafeInteger(value)) return fail('invalid-input');
      const normal = value === 0 ? 0 : value;
      budget.addBytes(String(normal).length);
      return normal;
    }
    case 'string':
      budget.addBytes(escapedJsonStringBytes(value, budget.remainingBytes()));
      return value;
    case 'object':
      break;
    default:
      return fail('invalid-input');
  }

  rejectProxyAndNativeBrands(value);
  if (path.has(value)) return fail('invalid-input');
  if (depth > MAX_JSON_DEPTH) return fail('too-large');

  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return fail('invalid-input');
    const length = value.length;
    if (length > MAX_JSON_NODES_PLUS_KEYS - budget.nodes) return fail('too-large');
    budget.addBytes(2 + (length > 0 ? length - 1 : 0));
    const keys = Reflect.ownKeys(value);
    if (keys.length !== length + 1) return fail('invalid-input');
    for (let i = 0; i < length; i += 1) {
      if (keys[i] !== String(i)) return fail('invalid-input');
    }
    if (keys[length] !== 'length') return fail('invalid-input');
    const descriptors = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>;
    const out: JsonValue[] = [];
    path.add(value);
    for (let i = 0; i < length; i += 1) {
      out.push(captureJson(dataValue(descriptors[String(i)]), depth + 1, path, budget));
    }
    path.delete(value);
    return out;
  }

  const entries = ownEntries(value, MAX_JSON_NODES_PLUS_KEYS - budget.nodes, 'too-large');
  budget.addNodes(entries.length);
  budget.addBytes(2 + (entries.length > 0 ? entries.length - 1 : 0));
  const out = nullObject();
  path.add(value);
  for (const [key, raw] of entries) {
    budget.addBytes(escapedJsonStringBytes(key, budget.remainingBytes()) + 1);
    const captured = captureJson(raw, depth + 1, path, budget);
    Object.defineProperty(out, key, { value: captured, enumerable: true, writable: true, configurable: true });
  }
  path.delete(value);
  return out;
}

function captureRefFields(documentId: unknown, revisionId: unknown, generation: unknown): RevisionRef {
  return {
    documentId: validUuid(documentId),
    revisionId: validDigest(revisionId),
    generation: validGeneration(generation),
  };
}

export function captureRef(value: unknown): RevisionRef {
  const [documentId, revisionId, generation] = readExact(value, ['documentId', 'revisionId', 'generation']);
  return captureRefFields(documentId, revisionId, generation);
}

function captureContentWithBudget(value: unknown, budget: Budget): Content {
  if (typeof value !== 'object' || value === null) return fail('invalid-input');
  rejectProxyAndNativeBrands(value);
  if (Array.isArray(value)) return fail('invalid-input');
  const entries = ownEntries(value, 3, 'invalid-input');
  const find = (name: string): unknown => entries.find(([key]) => key === name)?.[1];
  const kind = find('kind');
  if (kind === 'markdown') {
    if (entries.length !== 2) return fail('invalid-input');
    const body = find('body');
    if (typeof body !== 'string') return fail('invalid-input');
    rawUtf8Bytes(body, MAX_MARKDOWN_UTF8_BYTES);
    budget.addBytes('{"body":,"kind":"markdown"}'.length);
    budget.addBytes(escapedJsonStringBytes(body, budget.remainingBytes()));
    return { kind: 'markdown', body };
  }
  if (kind === 'json') {
    if (entries.length !== 3) return fail('invalid-input');
    const schemaId = validSchemaId(find('schemaId'));
    // find() cannot tell a missing key from undefined; undefined is rejected as unsupported by captureJson.
    if (!entries.some(([key]) => key === 'data')) return fail('invalid-input');
    budget.addBytes('{"data":,"kind":"json","schemaId":""}'.length + schemaId.length);
    const data = captureJson(find('data'), 0, new WeakSet<object>(), budget);
    return { kind: 'json', schemaId, data };
  }
  return fail('invalid-input');
}

export function captureContent(value: unknown): Content {
  return captureContentWithBudget(value, new Budget(0));
}

/** Exact canonical bytes of the record envelope around its content (all ASCII). */
function recordOverheadBytes(documentId: string, generation: number, parent: RevisionRef | null): number {
  const parentJson =
    parent === null
      ? 'null'
      : `{"documentId":"${parent.documentId}","generation":${parent.generation},"revisionId":"${parent.revisionId}"}`;
  return `{"content":,"documentId":"${documentId}","format":"${RECORD_FORMAT}","generation":${generation},"parent":${parentJson}}`
    .length;
}

function captureDerivation(
  documentId: string,
  generation: number,
  parent: RevisionRef | null,
  contentValue: unknown,
): Content {
  const budget = new Budget(recordOverheadBytes(documentId, generation, parent));
  return captureContentWithBudget(contentValue, budget);
}

export function captureRecord(value: unknown): RevisionRecord {
  const [format, documentIdRaw, generationRaw, parentRaw, contentRaw] = readExact(value, [
    'format',
    'documentId',
    'generation',
    'parent',
    'content',
  ]);
  if (format !== RECORD_FORMAT) return fail('invalid-input');
  const documentId = validUuid(documentIdRaw);
  const generation = validGeneration(generationRaw);
  const parent = parentRaw === null ? null : captureRef(parentRaw);
  if (parent === null) {
    if (generation !== 1) return fail('invalid-input');
  } else {
    if (parent.documentId !== documentId) return fail('parent-mismatch');
    if (parent.generation === Number.MAX_SAFE_INTEGER) return fail('invalid-input');
    if (generation !== parent.generation + 1) return fail('parent-mismatch');
  }
  const content = captureDerivation(documentId, generation, parent, contentRaw);
  return { format: RECORD_FORMAT, documentId, generation, parent, content };
}

export function captureCreate(value: unknown): { documentId: string; content: Content } {
  const [documentIdRaw, contentRaw] = readExact(value, ['documentId', 'content']);
  const documentId = validUuid(documentIdRaw);
  const content = captureDerivation(documentId, 1, null, contentRaw);
  return { documentId, content };
}

export function captureRevise(value: unknown): {
  documentId: string;
  expectedParent: RevisionRef;
  content: Content;
} {
  const [documentIdRaw, parentRaw, contentRaw] = readExact(value, ['documentId', 'expectedParent', 'content']);
  const documentId = validUuid(documentIdRaw);
  const expectedParent = captureRef(parentRaw);
  if (expectedParent.documentId !== documentId) return fail('parent-mismatch');
  if (expectedParent.generation === Number.MAX_SAFE_INTEGER) return fail('invalid-input');
  const content = captureDerivation(documentId, expectedParent.generation + 1, expectedParent, contentRaw);
  return { documentId, expectedParent, content };
}

export function sameRef(a: RevisionRef, b: RevisionRef): boolean {
  return a.documentId === b.documentId && a.revisionId === b.revisionId && a.generation === b.generation;
}

export function compatibleContent(a: Content, b: Content): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'json' && b.kind === 'json') return a.schemaId === b.schemaId;
  return true;
}
