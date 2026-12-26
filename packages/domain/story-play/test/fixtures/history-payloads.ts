/** Every payload's bytes anywhere in a history. */
export function payloadsOf(value: unknown): Uint8Array[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  if ('metadata' in value && 'data' in value) {
    return value.data instanceof Uint8Array ? [value.data] : [];
  }
  return Object.values(value).flatMap(payloadsOf);
}
