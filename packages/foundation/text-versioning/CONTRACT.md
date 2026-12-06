# Text Versioning contract

A pure, storage-free codec for versioned UTF-8 text. It encodes a text as a self-describing
frame, optionally as a zstd delta against a base text, and decodes a chain of frames back to
the text, verifying a SHA-256 digest. It performs no I/O: callers persist frames, track chain
metadata and decide when to use a delta.

## Frames

`Frame = { encoding: 'raw' | 'zstd' | 'zstd-delta', payload: Buffer }`

| Encoding | Payload |
| --- | --- |
| `raw` | The UTF-8 bytes. Used when zstd does not make them smaller. May be empty (the empty text). |
| `zstd` | A zstd frame of the text, level 3. Never empty. |
| `zstd-delta` | A zstd frame of the text with the base text as dictionary, level 9, window log `max(17, ceil(log2(baseBytes + textBytes + 1)))`, hash and chain logs `min(windowLog, 22)`. Never empty. |

The delta window must cover base plus target, and the hash and chain tables must be sized to
index a multi-MB dictionary; at level 9 defaults a high-entropy base degenerates to a near-full
frame. Frames decode with `ZSTD_d_windowLogMax = 27` (128 MiB) and are
interoperable with the reference `zstd --long=27 --patch-from` tool.

## Exports

- `digestOf(text)`: SHA-256 hex of the UTF-8 bytes. `RangeError` for a lone surrogate or text over `MAX_TEXT_BYTES` (8 MiB).
- `encodeFull(text)`, `encodeDelta(text, baseText)`: async, return a `Frame`.
- `decodeChain(framesRootFirst, expectedDigest)`: decodes root first, each delta using the previous text as its dictionary, and verifies the digest.
- `decodeFrom(baseText, framesAfterBase, expectedDigest)`: the same, starting from an already decoded ancestor.
- Failure: `CorruptContentError` for a delta-first chain, an empty compressed payload, an unknown encoding, a non-Buffer payload, an undecodable frame, an empty chain, or a digest mismatch.
- `CHAIN_POLICY` and `ChainPolicy`: `maxDepth 32`, `maxReconstructionBytes 128 MiB`, `maxChainFactor 2`, `maxDependents 16`. The policy is tunable without a format change.
- `deltaAllowed(base, textBytes, policy?)`, with `base = {depth, chainBytes, liveDependents}`:
  - `liveDependents < maxDependents`
  - `depth + 1 <= maxDepth`
  - `(depth + 2) * textBytes <= maxReconstructionBytes`
- `acceptDelta(base, textBytes, deltaBytes, fullBytes?, policy?)`:
  - `base.chainBytes + deltaBytes <= maxChainFactor * textBytes`
  - and either `deltaBytes * 4 < textBytes` or `deltaBytes < fullBytes`. The caller encodes the full frame only when the first alternative fails.

The base's liveness and dependent count are the caller's facts; this package only applies the numbers.

## Admission

An encode or decode whose input (text, base or payload) exceeds 1 MiB takes one of 4 per-process permits. When 64 callers already wait, further large calls throw `CodecBusyError` immediately rather than queue. Smaller inputs are never limited. A small payload that expands past 1 MiB when decoded is not metered.

## Module format

ESM with no top-level `await`, so CommonJS consumers can `require()` it on Node 24.
