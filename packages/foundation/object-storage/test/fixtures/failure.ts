/** A failure as the S3 SDK throws it. */
export function failure(name: string, status: number | undefined): Error {
  return Object.assign(new Error(name), {
    name,
    $metadata: { httpStatusCode: status },
  });
}

/** What the call rejected with, or `undefined` when it did not reject. */
export async function thrownBy(call: Promise<unknown>): Promise<unknown> {
  return await call.then(
    () => undefined,
    (error: unknown) => error,
  );
}

/** The `cause` of an error, for a comparison by identity. */
export function causeOf(error: unknown): unknown {
  return error instanceof Error ? error.cause : 'not an error';
}
