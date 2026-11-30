import {
  DocumentVersioningError,
  MAX_LOGICAL_RECORD_BYTES,
  escapedJsonStringBytes,
  type Content,
  type JsonValue,
  type RevisionRecord,
} from './model.js';

// Defensive recursion bound for callers that bypass capture: JSON depth cap plus record/content wrappers.
const MAX_WALK_DEPTH = 96;

function fail(code: 'invalid-input' | 'too-large'): never {
  throw new DocumentVersioningError(code);
}

class Sink {
  private readonly parts: string[] = [];
  private bytes = 0;

  /** Append a fragment whose UTF-8 length is already known. */
  push(fragment: string, utf8Bytes: number): void {
    this.bytes += utf8Bytes;
    if (this.bytes > MAX_LOGICAL_RECORD_BYTES) fail('too-large');
    this.parts.push(fragment);
  }

  ascii(fragment: string): void {
    this.push(fragment, fragment.length);
  }

  string(value: string): void {
    // Counts escaped UTF-8 within the remaining budget before any escaping/concatenation work.
    const n = escapedJsonStringBytes(value, MAX_LOGICAL_RECORD_BYTES - this.bytes);
    this.push(JSON.stringify(value), n);
  }

  finish(): Buffer {
    return Buffer.from(this.parts.join(''), 'utf8');
  }
}

function ownDataValue(object: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) return fail('invalid-input');
  return descriptor.value;
}

function walk(value: unknown, depth: number, sink: Sink): void {
  if (depth > MAX_WALK_DEPTH) fail('too-large');
  if (value === null) return sink.ascii('null');
  switch (typeof value) {
    case 'boolean':
      return sink.ascii(value ? 'true' : 'false');
    case 'number': {
      if (!Number.isFinite(value)) return fail('invalid-input');
      return sink.ascii(String(value === 0 ? 0 : value));
    }
    case 'string':
      return sink.string(value);
    case 'object':
      break;
    default:
      return fail('invalid-input');
  }
  if (Array.isArray(value)) {
    sink.ascii('[');
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) sink.ascii(',');
      walk(ownDataValue(value, String(i)), depth + 1, sink);
    }
    sink.ascii(']');
    return;
  }
  // Default sort compares UTF-16 code units: explicit ordinal order, never locale-aware.
  const keys = Object.keys(value).sort();
  sink.ascii('{');
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i] as string;
    if (i > 0) sink.ascii(',');
    sink.string(key);
    sink.ascii(':');
    walk(ownDataValue(value, key), depth + 1, sink);
  }
  sink.ascii('}');
}

/** Canonical bytes of already captured data (null-prototype or plain objects with own data properties). */
export function canonicalBytes(value: JsonValue | Content | RevisionRecord): Buffer {
  const sink = new Sink();
  walk(value, 0, sink);
  return sink.finish();
}
