import { Readable } from 'node:stream';

export interface BodyLog {
  pulls?: number;
  offset?: number;
  destroyed?: boolean;
}

/** Lazy source of small views over larger distinct backing arrays; `log` records pulls and teardown. */
export function body(bytes: Uint8Array, log: BodyLog = {}, step = 3): Readable {
  return new Readable({
    objectMode: true,
    highWaterMark: 1,
    read() {
      log.pulls = (log.pulls ?? 0) + 1;
      const offset = (log.offset ??= 0);
      if (offset >= bytes.length) {
        this.push(null);
        return;
      }
      const backing = new Uint8Array(bytes.length + 64).fill(0xee);
      backing.set(bytes, 32);
      const end = Math.min(offset + step, bytes.length);
      this.push(backing.subarray(32 + offset, 32 + end));
      log.offset = end;
    },
    destroy(error, callback) {
      log.destroyed = true;
      callback(error);
    },
  });
}

export function sample(length: number): Uint8Array {
  return Uint8Array.from({ length }, (_, i) => (i * 7 + 1) & 0xff);
}
