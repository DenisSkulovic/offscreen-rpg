function readField(value: unknown, name: string): unknown {
  try {
    return typeof value === 'object' && value !== null
      ? Reflect.get(value, name)
      : undefined;
  } catch {
    return undefined;
  }
}

export function httpStatus(error: unknown): number | undefined {
  const status = readField(readField(error, '$metadata'), 'httpStatusCode');
  return typeof status === 'number' ? status : undefined;
}

/** Only an explicit NoSuchKey answered with HTTP 404 is absence; everything else is unavailable. */
export function isNoSuchKey(error: unknown) {
  return readField(error, 'name') === 'NoSuchKey' && httpStatus(error) === 404;
}
