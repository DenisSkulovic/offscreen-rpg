import { TextEncoder, types } from 'node:util';

export type LibraryErrorCode =
  | 'invalid-input'
  | 'limit-exceeded'
  | 'not-found'
  | 'conflict'
  | 'not-eligible'
  | 'busy'
  | 'unavailable'
  | 'corrupt'
  | 'uncertain';

const ERROR_MESSAGES: Readonly<Record<LibraryErrorCode, string>> = {
  'invalid-input': 'Library input is invalid.',
  'limit-exceeded': 'Library input exceeds a size limit.',
  'not-found': 'Library resource was not found.',
  conflict: 'Library state conflicts with the request.',
  'not-eligible': 'Library operation is not eligible.',
  busy: 'Library is busy.',
  unavailable: 'Library is unavailable.',
  corrupt: 'Library data is corrupt.',
  uncertain: 'Library outcome is uncertain.',
};

export class LibraryError extends Error {
  readonly code: LibraryErrorCode;

  constructor(code: LibraryErrorCode) {
    super(ERROR_MESSAGES[code]);
    this.name = 'LibraryError';
    this.code = code;
  }
}

const textEncoder = new TextEncoder();
const MAX_DEPTH = 32;
const MAX_NODES = 100_000;

function fail(code: 'invalid-input' | 'limit-exceeded'): never {
  throw new LibraryError(code);
}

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

function ownEntries(
  value: object,
  maxKeys: number,
  overflow: 'invalid-input' | 'limit-exceeded',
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

class Budget {
  bytes = 0;
  nodes = 0;

  constructor(private readonly byteCap: number) {}

  addBytes(n: number): void {
    this.bytes += n;
    if (this.bytes > this.byteCap) fail('limit-exceeded');
  }

  addNodes(n: number): void {
    this.nodes += n;
    if (this.nodes > MAX_NODES) fail('limit-exceeded');
  }

  remainingBytes(): number {
    return this.byteCap - this.bytes;
  }
}

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

function nullObject(): { [key: string]: JsonValue } {
  return Object.create(null) as { [key: string]: JsonValue };
}

function captureJson(
  value: unknown,
  depth: number,
  path: WeakSet<object>,
  budget: Budget,
): JsonValue {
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
      if (!Number.isFinite(value)) fail('invalid-input');
      if (!Number.isSafeInteger(value)) fail('invalid-input');
      if (Object.is(value, -0)) fail('invalid-input');
      budget.addBytes(String(value).length);
      return value;
    }
    case 'string': {
      budget.addBytes(textEncoder.encode(value).length);
      return value;
    }
    case 'object':
      break;
    default:
      fail('invalid-input');
  }

  if (typeof value === 'object' && value !== null) {
    rejectProxyAndNativeBrands(value);
  } else {
    fail('invalid-input');
  }

  if (path.has(value)) fail('invalid-input');
  if (depth > MAX_DEPTH) fail('limit-exceeded');

  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) fail('invalid-input');
    const length = value.length;
    if (length > MAX_NODES - budget.nodes) fail('limit-exceeded');
    const keys = Reflect.ownKeys(value);
    if (keys.length !== length + 1) fail('invalid-input');
    for (let i = 0; i < length; i += 1) {
      if (keys[i] !== String(i)) fail('invalid-input');
    }
    if (keys[length] !== 'length') fail('invalid-input');
    const descriptors = Object.getOwnPropertyDescriptors(value) as Record<string, PropertyDescriptor>;
    const out: JsonValue[] = [];
    path.add(value);
    for (let i = 0; i < length; i += 1) {
      out.push(captureJson(dataValue(descriptors[String(i)]), depth + 1, path, budget));
    }
    path.delete(value);
    return out;
  }

  const entries = ownEntries(value, MAX_NODES - budget.nodes, 'limit-exceeded');
  budget.addNodes(entries.length);
  const out = nullObject();
  path.add(value);
  for (const [key, raw] of entries) {
    budget.addBytes(textEncoder.encode(key).length);
    const captured = captureJson(raw, depth + 1, path, budget);
    Object.defineProperty(out, key, { value: captured, enumerable: true, writable: true, configurable: true });
  }
  path.delete(value);
  return out;
}

export function captureLibraryValue(value: unknown, byteCap: number): unknown {
  if (byteCap < 0 || !Number.isSafeInteger(byteCap)) fail('invalid-input');
  if (typeof value === 'object' && value !== null) {
    if (types.isProxy(value)) fail('invalid-input');
  }
  const budget = new Budget(byteCap);
  return captureJson(value, 0, new WeakSet(), budget);
}