import {
  decodeCompactNarrativeJson,
  type NarrativeFrameCap,
  type NarrativeFrameDecode,
} from '@offscreen/campaign-contracts/narrative-wire';

export type NarrativeResponseCap = Extract<
  NarrativeFrameCap,
  1024 | 131072 | 196608
>;
export type NarrativeResponseFrameRead = Readonly<{
  result: Promise<NarrativeFrameDecode>;
  settled: Promise<'settled' | 'cleanup-failed'>;
}>;

const FRAMING: NarrativeFrameDecode = { ok: false, reason: 'framing' };
const SIZE: NarrativeFrameDecode = { ok: false, reason: 'size' };

export function beginNarrativeResponseFrame(
  body: ReadableStream<Uint8Array> | null,
  cap: NarrativeResponseCap,
  signal: AbortSignal,
  onCheckpoint?: () => void,
): NarrativeResponseFrameRead {
  let resolve!: (value: NarrativeFrameDecode) => void;
  let reject!: (reason: unknown) => void;
  const result = new Promise<NarrativeFrameDecode>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  // The actual result remains rejecting for its caller; avoid an unobserved rejection
  // if the caller has not yet attached while a synchronous abort/checkpoint fires.
  void result.catch(() => undefined);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let ended = false;
  let cancellation: Promise<boolean> | undefined;
  const aborted = () => new DOMException('Aborted', 'AbortError');
  const cancel = (): Promise<boolean> | undefined => {
    if (!reader || ended) return undefined;
    if (!cancellation) {
      try {
        cancellation = reader.cancel().then(
          () => true,
          () => false,
        );
      } catch {
        cancellation = Promise.resolve(false);
      }
    }
    return cancellation;
  };
  const onAbort = (): void => {
    reject(aborted());
    // Initiate once to unblock an actual pending read. Its promise is retained.
    cancel();
  };
  const checkpoint = (): void => {
    if (signal.aborted) throw aborted();
    onCheckpoint?.();
    if (signal.aborted) throw aborted();
  };
  const settled = (async (): Promise<'settled' | 'cleanup-failed'> => {
    if (body === null) {
      if (signal.aborted) reject(aborted());
      else resolve(FRAMING);
      return 'settled';
    }
    try {
      reader = body.getReader();
    } catch {
      if (signal.aborted) reject(aborted());
      else resolve(FRAMING);
      return 'cleanup-failed';
    }
    const owned = reader;
    let decoded: NarrativeFrameDecode | undefined;
    let cleanupOk = true;
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      checkpoint();
      if (cap !== 1024 && cap !== 131072 && cap !== 196608) {
        resolve(FRAMING);
      } else {
        const bytes = new Uint8Array(cap);
        let count = 0;
        for (;;) {
          let step: ReadableStreamReadResult<Uint8Array>;
          try {
            // Exactly one actual read in flight. No Promise.race or new clock.
            step = await owned.read();
          } catch {
            if (signal.aborted) throw aborted();
            resolve(FRAMING);
            break;
          }
          if (step.done && cancellation === undefined) ended = true;
          checkpoint();
          if (step.done) {
            decoded = decodeCompactNarrativeJson(bytes.subarray(0, count), cap);
            checkpoint();
            break;
          }
          if (!(step.value instanceof Uint8Array)) {
            resolve(FRAMING);
            break;
          }
          if (step.value.byteLength > cap - count) {
            resolve(SIZE);
            break;
          }
          bytes.set(step.value, count);
          count += step.value.byteLength;
        }
      }
    } catch (error) {
      reject(error);
    } finally {
      signal.removeEventListener('abort', onAbort);
      // Even if cancellation completed the pending read, await its real promise.
      const pending = cancellation ?? cancel();
      if (pending !== undefined) cleanupOk = await pending;
      try {
        owned.releaseLock();
      } catch {
        cleanupOk = false;
      }
    }
    if (decoded !== undefined) resolve(cleanupOk ? decoded : FRAMING);
    return cleanupOk ? 'settled' : 'cleanup-failed';
  })();
  return { result, settled };
}
