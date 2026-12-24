/** The SQLSTATE of a failed statement: on the error, or on the driver error it wraps. */
export function sqlErrorCode(error: unknown): string | undefined {
  for (const candidate of [Reflect.get(Object(error), 'cause'), error]) {
    const code: unknown = Reflect.get(Object(candidate), 'code');
    if (typeof code === 'string') {
      return code;
    }
  }
  return undefined;
}
