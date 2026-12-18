// Canonical JSON: sorted keys, undefined members dropped as JSON.stringify drops them. Used to
// compare JSON values and to digest them; safe in Workflow code.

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

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      );
    return `{${entries.join(',')}}`;
  }
  return jsonText(value) ?? 'null';
}
