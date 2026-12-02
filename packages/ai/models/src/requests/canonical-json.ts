const textEncoder = new TextEncoder();

export class CanonicalJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CanonicalJsonError';
  }
}

function fail(message: string): never {
  throw new CanonicalJsonError(message);
}

function hasUnpairedSurrogates(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (index + 1 >= value.length) {
        return true;
      }
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownDataValue(object: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined) {
    fail('missing own property');
  }
  if (!Object.hasOwn(descriptor, 'value')) {
    fail('accessor property refused');
  }
  return descriptor.value;
}

function compareUtf16CodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function serializeString(value: string): string {
  if (hasUnpairedSurrogates(value)) {
    fail('unpaired UTF-16 surrogate refused');
  }
  return JSON.stringify(value);
}

function serializeNumber(value: number): string {
  if (!Number.isFinite(value)) {
    fail('non-finite number refused');
  }
  return String(value);
}

function walk(value: unknown, seen: WeakSet<object>, parts: string[]): void {
  if (value === undefined) {
    fail('undefined refused');
  }
  if (value === null) {
    parts.push('null');
    return;
  }
  switch (typeof value) {
    case 'boolean':
      parts.push(value ? 'true' : 'false');
      return;
    case 'number':
      parts.push(serializeNumber(value));
      return;
    case 'string':
      parts.push(serializeString(value));
      return;
    case 'object':
      break;
    default:
      fail('unsupported value type');
  }

  if (Array.isArray(value)) {
    parts.push('[');
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) {
        parts.push(',');
      }
      const entry = ownDataValue(value, String(index));
      if (entry === undefined) {
        fail('undefined refused');
      }
      walk(entry, seen, parts);
    }
    parts.push(']');
    return;
  }

  if (!isPlainObject(value)) {
    fail('unknown prototype refused');
  }
  if (seen.has(value)) {
    fail('cycle refused');
  }
  seen.add(value);

  const keys = Object.keys(value).sort(compareUtf16CodeUnits);
  parts.push('{');
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index] as string;
    if (index > 0) {
      parts.push(',');
    }
    parts.push(serializeString(key));
    parts.push(':');
    const child = ownDataValue(value, key);
    if (child === undefined) {
      fail('undefined refused');
    }
    walk(child, seen, parts);
  }
  parts.push('}');
}

/** Canonical JSON bytes for strict JSON data values. */
export function canonicalJson(value: unknown): string {
  const parts: string[] = [];
  walk(value, new WeakSet<object>(), parts);
  const output = parts.join('');
  textEncoder.encode(output);
  return output;
}
