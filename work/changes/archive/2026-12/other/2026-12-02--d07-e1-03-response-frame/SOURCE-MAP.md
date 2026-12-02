# D07-E1-03 | exact source and transport contract

Target `13ba922408857be719f4d52378a0a6fa18dc6b4f` contains `packages/story-interface/src/narrative-wire.ts` (blob `040b06ddbde8f97dd1d63e7165948b015b198283`) and manifest public `./narrative-wire` (blob `d95d1046995b1d5b8e5338d3fcb2bc0fd12e7420`). Actual `decodeCompactNarrativeJson(bytes: Uint8Array, cap: NarrativeFrameCap): NarrativeFrameDecode`, cap union 1024|2048|131072|196608; outcome readonly `{ok:true,value:unknown}` or `{ok:false,reason:'size'|'framing'}`. The web package already depends on `@offscreen/story-interface`; TS uses DOM and bundler resolution; local shared API test convention `classify-nest-status.test.ts`, existing `vitest.config.ts` and `src/test/setup.ts`. Both new paths absent. Actual existing `apps/web/src/server/nest-reader.ts::guardedFetch` is legacy and keeps its 4MiB policy; do not edit it. D08 accepted source `3786ec56b6f54bed48a22947154a4a9d0861aa51` has fixture-only `apps/web/src/features/developer-tools/d08-fixture/protocol.ts::readBounded` (4096, chunk list, fixture-specific decode) and `src/server/d08-reader.ts::readD08Fixture`. They are absent on this D07 target and not dependencies; keep the fixture behavior unchanged. The narrative helper is shared by future new browser/SSR adapters, not a second route/DTO authority. `apps/web/src/shared/api/web-owner.ts::OwnerFence.assertCurrent` is the caller-owned synchronous checkpoint; never import React/fence/store or credentials in this helper.

## Exact interface and algorithm

Implement the following source shape at `apps/web/src/shared/api/narrative-response-frame.ts`. No extra public function, generic transport, new policy or data owner. `body` is the actual already acquired Fetch response body (decoded bytes), cap comes from the later trusted route/error descriptor, signal is the existing combined caller/deadline signal, optional checkpoint is synchronous and throws on invalidated exact capture. Only response caps 1024, 131072, 196608; 2048 is request-only here. Reuse 01 for parsing; no JSON.parse/stringify here. Result rejects with fixed AbortError on abort (no arbitrary signal reason) or the exact caller checkpoint exception; stream/lock errors yield framing. `settled` is an actual cleanup promise (not a race), reports failure explicitly, and is never an assertion of server settlement. Caller must retain exact local flight through both actual fetch and this settlement; it may report logical failure early, but never release a flight on `result` alone. A success is published only after end, decode, final checkpoint and lock release. No fresh timeout. Header/owner/status/redirect handling and the full 5s policy are the future transport caller's responsibility; do not infer acceptance from a decoded frame.

```ts
import {
  decodeCompactNarrativeJson,
  type NarrativeFrameCap,
  type NarrativeFrameDecode,
} from '@offscreen/story-interface/narrative-wire';

export type NarrativeResponseCap = Extract<NarrativeFrameCap, 1024 | 131072 | 196608>;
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
        cancellation = reader.cancel().then(() => true, () => false);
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
```

Formatting and trivial type-narrowing corrections allowed without changing the state machine. Abort can synchronously initiate cancel even while read pending; cancellation fulfilling the read is not proof its underlying cancel promise completed. Always retain and await the original cancellation promise even when read returns done, then release the acquired lock once. Never cancel a foreign locked stream or cancel an ordinary complete body. A checkpoint that throws after a complete end must reject, not publish. If caller aborts during its checkpoint, the abort wins. No array of chunks, trusting declared Content-Length, second decoder, response DTO parser, owner storage, retry, logging or application registration. Ordinary host/network faults are not durable refusal. In the future adapter, rejection/cleanup-failed is an unavailable/protocol outcome as appropriate; it never certifies absent admission. Actual fetch/headers, crossed owner and DTO correlation, resource capture, full client settlement/retry gates and native browser/SSR qualification remain named downstream obligations. An unexpected allocator/platform exception must fail closed; no raw payload diagnostics.
