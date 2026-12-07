// Real codec saturation for the native saturation cases.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { CodecBusyError, encodeFull } from '@offscreen/text-versioning';

/** Random base64 lines: compresses to about 75%, so its zstd frame is over the 1 MiB admission threshold. */
export const randomText = (bytes: number): string =>
  randomBytes(Math.ceil((bytes * 3) / 4))
    .toString('base64')
    .slice(0, bytes)
    .replace(/(.{76})/g, '$1\n');

/** More concurrent large codec jobs than admission takes, refilled until stopped; resolves once it refuses. */
export async function saturateCodec(): Promise<() => Promise<void>> {
  const payload = randomText(1_500_000);
  let stop = false;
  let refused = 0;
  const workers = Array.from({ length: 200 }, async () => {
    while (!stop) {
      try {
        await encodeFull(payload);
      } catch (error) {
        if (!(error instanceof CodecBusyError)) throw error;
        refused += 1;
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  });
  const deadline = Date.now() + 10_000;
  while (refused < 20) {
    assert.ok(Date.now() < deadline, 'the codec admission never saturated');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return async () => {
    stop = true;
    await Promise.all(workers);
  };
}
