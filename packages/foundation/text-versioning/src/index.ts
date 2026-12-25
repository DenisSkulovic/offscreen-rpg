export {
  /** @public A consumer decides about a delta before it stores one (TV-12). */
  acceptDelta,
  /** @public A consumer derives its own policy from it (TV-11, TV-12). */
  CHAIN_POLICY,
  /** @public A consumer asks whether a base may take a delta (TV-11). */
  deltaAllowed,
} from './encoding/chain-policy.rules.js';
/** @public The argument of the two rules above. */
export type { DeltaBase } from './encoding/chain-policy.rules.js';
export { calculateDigest } from './encoding/content.rules.js';
export {
  CodecBusyError,
  CorruptContentError,
} from './encoding/encoding.errors.js';
/** @public The limit a consumer checks its own texts against (TV-25). */
export { MAX_TEXT_BYTES } from './encoding/frame.types.js';
/** @public What the encoding service answers. */
export type { ContentEncoding, Frame } from './encoding/frame.types.js';
/** @public What `createTextEncoding` answers. */
export type { TextEncodingService } from './encoding/text-encoding.service.js';
/** @public A consumer without the store encodes texts itself (TV-25). */
export { createTextEncoding } from './text-encoding.module.js';
