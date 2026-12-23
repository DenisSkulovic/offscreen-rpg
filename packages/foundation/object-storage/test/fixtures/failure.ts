/** A failure as the S3 SDK throws it. */
export const failure = (name: string, status: number | undefined) =>
  Object.assign(new Error(name), {
    name,
    $metadata: { httpStatusCode: status },
  });
