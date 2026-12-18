/** The value when it is an AbortSignal, else undefined. */
export function abortSignalOf(value: unknown): AbortSignal | undefined {
  return value instanceof AbortSignal ? value : undefined;
}
