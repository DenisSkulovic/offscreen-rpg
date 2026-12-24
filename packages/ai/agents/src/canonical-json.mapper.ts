// Canonical JSON: sorted keys, undefined members dropped as JSON.stringify drops them. Used to
// compare JSON values and to digest them; safe in Workflow code.
import type { JSONValue } from 'ai';

/** JSON.stringify is typed `string` but returns `undefined` for undefined, functions and symbols. */
export function jsonText(value: unknown): string | undefined {
  if (
    value === undefined ||
    typeof value === 'function' ||
    typeof value === 'symbol'
  ) {
    return undefined;
  }
  return JSON.stringify(value);
}

/** Serialized UTF-8 bytes of a JSON value, or undefined when it has no JSON form. */
export function jsonBytes(value: unknown): number | undefined {
  try {
    const text = jsonText(value);
    return text === undefined
      ? undefined
      : new TextEncoder().encode(text).length;
  } catch {
    return undefined;
  }
}

/** A JSON copy of `value`, or undefined when it has no JSON form (throws as JSON.stringify does). */
export function copyAsJson(value: unknown): JSONValue | undefined {
  const text = jsonText(value);
  if (text === undefined) {
    return undefined;
  }
  const parsed: unknown = JSON.parse(text);
  return isJsonValue(parsed) ? parsed : undefined;
}

function isJsonValue(value: unknown): value is JSONValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  return typeof value === 'object' && Object.values(value).every(isJsonValue);
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((key): [string, unknown] => [key, Reflect.get(value, key)])
      .filter(([, member]) => member !== undefined)
      .map(
        ([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`,
      );
    return `{${entries.join(',')}}`;
  }
  return jsonText(value) ?? 'null';
}
