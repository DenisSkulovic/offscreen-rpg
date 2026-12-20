/** Reads a response body up to `maxBytes`; past it, cancels the body and returns `too_large`. */
export async function readBounded(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | 'too_large'> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN);
  if (declared > maxBytes) {
    await response.body?.cancel();
    return 'too_large';
  }
  if (response.body === null) {
    return new Uint8Array();
  }
  const reader: ReadableStreamDefaultReader<Uint8Array> =
    response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return 'too_large';
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** The caller's signal and the call deadline, as one signal, and which of them fired. */
export function callSignal(
  signal: AbortSignal | undefined,
  deadlineMs: number,
): { signal: AbortSignal; why: () => 'deadline' | 'aborted' } {
  const deadline = AbortSignal.timeout(deadlineMs);
  const combined =
    signal === undefined ? deadline : AbortSignal.any([signal, deadline]);
  return {
    signal: combined,
    why: () => (signal?.aborted === true ? 'aborted' : 'deadline'),
  };
}
