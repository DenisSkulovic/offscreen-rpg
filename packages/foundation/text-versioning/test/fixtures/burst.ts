import {
  CodecBusyError,
  CorruptContentError,
} from '../../src/encoding/encoding.errors.js';

/** Starts `count` calls at once and tallies how each one ended. */
export async function burst<T>(count: number, call: (i: number) => Promise<T>) {
  const settled = await Promise.allSettled(
    Array.from({ length: count }, (_, i) => call(i)),
  );
  const rejected = settled.flatMap((r) =>
    r.status === 'rejected' ? [r.reason as unknown] : [],
  );
  return {
    accepted: count - rejected.length,
    busy: rejected.filter((e) => e instanceof CodecBusyError).length,
    corrupt: rejected.filter((e) => e instanceof CorruptContentError).length,
    values: settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
  };
}
