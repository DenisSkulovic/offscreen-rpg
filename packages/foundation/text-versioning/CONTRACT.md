# Text Versioning requirements

Component requirements of `@offscreen/text-versioning`, ID prefix `TV`. **Owns:** the frame format of versioned text, exact digest-verified reconstruction, the delta-chain admissibility predicates and the per-process bound on codec work. **Does not own:** storing frames or chain metadata, or deciding which version is a delta's base (the consumers below). Usage and development notes are in the [README](README.md).

## Purpose

A storage-free codec for versioned UTF-8 text: it encodes a text as a self-describing frame, optionally as a delta against a base text, and rebuilds the exact text from a chain of frames. [Document Collections](../../platform/document-collections/REQUIREMENTS.md) and [Story Play](../../domain/story-play/REQUIREMENTS.md) persist the frames and digests it produces and rebuild texts from them.

## Required behavior

**Frames.** The frame format is persisted by the consumers. Its interface specification is the `Frame` and `ContentEncoding` types in [`src/index.ts`](src/index.ts).

- **TV-1** A frame names its encoding: `raw`, `zstd` or `zstd-delta`.
- **TV-2** A `raw` payload is the text's UTF-8 bytes and may be empty (the empty text). A `zstd` payload is a zstd frame of those bytes. A `zstd-delta` payload is a zstd frame of those bytes with the base text's UTF-8 bytes as dictionary. A compressed payload is never empty.
- **TV-3** Every compressed payload is a single standard zstd frame ([RFC 8878](https://www.rfc-editor.org/rfc/rfc8878)) with no wrapper, so stored content stays readable without this package: any conforming decoder reads a `zstd` payload alone and a `zstd-delta` payload with the base text's UTF-8 bytes as a raw-content dictionary.

**Text validity and digest.**

- **TV-4** `digestOf(text)` is the lowercase hexadecimal SHA-256 of the text's UTF-8 bytes. Consumers persist it.
- **TV-5** If a text or base text is not well-formed Unicode or exceeds the [text limit](#bounds), `digestOf`, `encodeFull`, `encodeDelta` and `decodeFrom` throw `RangeError` and produce nothing.

**Encoding.**

- **TV-6** `encodeFull(text)` returns one frame that decodes alone to exactly the text. When compression does not make the text smaller, the frame is `raw`.
- **TV-7** `encodeDelta(text, baseText)` returns one `zstd-delta` frame that decodes to exactly the text given exactly the base text.

**Decoding.**

- **TV-8** `decodeChain(framesRootFirst, expectedDigest)` decodes the frames in order, each delta against the text decoded before it, and returns the text only when its digest equals `expectedDigest`.
- **TV-9** `decodeFrom(baseText, framesAfterBase, expectedDigest)` does the same starting from an already decoded ancestor.
- **TV-10** If the chain is empty or starts with a delta, or a frame has an unknown encoding, a payload that is not a `Buffer`, an empty compressed payload or content that does not decode, or the result exceeds the text limit or fails the digest, the call fails with `CorruptContentError` and returns no text.
- **TV-23** If the decoded bytes are not well-formed UTF-8, the call fails with `CorruptContentError` and returns no text, even when they match `expectedDigest`; a decoded text is never repaired with replacement characters.

**Delta-chain admissibility.** The consumer supplies the facts about the base (`depth`, `chainBytes`, `liveDependents`); this package only applies the policy to them.

- **TV-11** `deltaAllowed(base, textBytes, policy?)` is true only when the base has fewer live dependents than the policy allows, the new delta stays within the maximum depth, and rebuilding the new text, counted as `(depth + 2) × textBytes`, stays within the reconstruction cap.
- **TV-12** `acceptDelta(base, textBytes, deltaBytes, fullBytes?, policy?)` is true only when the chain's delta bytes stay within the chain factor times the text size, and the delta is either under a quarter of the text or smaller than the full frame. Without `fullBytes` only the first two conditions are applied, so a caller encodes the full frame only after a `false`, and that frame is both the comparison and the fallback.

**Admission.** Constrained by [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).

- **TV-13** A metered call holds one process-wide permit for its whole duration: every frame, the digest check and the result. Encoding is metered when the text or base exceeds the admission threshold; decoding is metered when any frame is compressed, or when a raw payload or the base exceeds the threshold.
- **TV-14** When every permit is held and the waiting queue is full, a further metered call is refused immediately with `CodecBusyError` and encodes or decodes nothing. Consumers treat it as transient.
- **TV-15** `digestOf` and unmetered calls never wait for a permit.

**Module format.**

- **TV-16** The package is ESM without top-level `await`, so CommonJS consumers ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)) can `require()` it on Node 24.

**Public surface.**

- **TV-25** `@offscreen/text-versioning`, its only export entry, exports at runtime `CHAIN_POLICY`, `CodecBusyError`, `CorruptContentError`, `MAX_TEXT_BYTES`, `acceptDelta`, `decodeChain`, `decodeFrom`, `deltaAllowed`, `digestOf`, `encodeDelta` and `encodeFull`, and nothing else; the types `Frame` and `ContentEncoding` are part of the contract.

## Invariants

- **TV-17** A returned text is exactly the text that was encoded: decoding never returns a text that failed digest verification, and never a partial text.
- **TV-18** The package performs no I/O and holds no state other than the admission limiter (inspection).
- **TV-19** Changing the chain policy, the admission policy or the encoder's compression settings never changes the frame format and never makes a stored frame undecodable.
- **TV-24** An encoding name, once written, keeps its meaning: a different payload format takes a new name, and decoding keeps accepting every name ever written.

## Bounds

- **TV-20** **Limit:** a text is at most `MAX_TEXT_BYTES`, 8 MiB of UTF-8, on encoding and on decoding. It is at least the largest text a consumer stores: a document body ([DC-84](../../platform/document-collections/REQUIREMENTS.md#bounds)) and a working file in [Story Play](../../domain/story-play/REQUIREMENTS.md#bounds), both 8 MiB.
- **TV-21** **Limit:** decoding never uses a window larger than 128 MiB (2^27). A frame that requires more fails as corrupt instead of allocating.
- **Policy:** maximum chain depth, reconstruction cap, chain factor and dependents per base: `CHAIN_POLICY` in [`src/index.ts`](src/index.ts). A consumer may pass its own policy.
- **Policy:** admission threshold, permits and queue length: `DEFAULT_ADMISSION` in [`src/admission.ts`](src/admission.ts).

## Best effort

- **TV-22** A delta is attempted to be much smaller than the full text when the base and the text share content. A poor delta is permitted: `acceptDelta` lets the consumer store a full frame instead, and delta size never affects correctness.

## Not required

- Storing frames, digests, chain metadata and content tables, and deciding which version is a delta's base: the consumers ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)).
- Authorization, SQL and any other I/O.
- Deletion, retention or erasure of stored text: the consumer that stores it ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure)).
- Byte-identical frames for the same input across versions or settings: a frame's identity is its text's digest, never its payload bytes.
- Bounding memory the caller holds (texts, frames, results), the inputs of waiting callers, unmetered calls, or a caller's operation that makes several codec calls. Such an operation takes a permit per call and can be refused partway through; the consumer bounds it.
