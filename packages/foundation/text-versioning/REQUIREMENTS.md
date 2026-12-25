# packages/foundation/text-versioning requirements

- **ID prefix:** `TV`
- **Kind:** server package
- **Owns:** the frame format of versioned text, exact digest-verified reconstruction, delta-chain admissibility, the per-process bound on codec work, and the persistence of versioned text: scoped stored texts, their frames and delta relationships, bounded reconstruction, integrity states and whole-scope erasure.
- **Does not own:** what a stored text means, who may read it, which earlier text is reused or is a delta base, how writers are serialized or when erasure happens ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)); connections and transactions ([`@offscreen/db`](../db/REQUIREMENTS.md)).

## Purpose

A codec and a store for versioned UTF-8 text: the codec encodes a text as a frame, alone or as a delta, and rebuilds it exactly; the store keeps those frames in PostgreSQL inside its consumers' transactions, so that they share one implementation of stored text.
Consumers: Document Collections, Story Play and Model Execution.

## Interface

### Offers

The package has three entries: the root (the codec, storage-free), `./store` and `./db`.

| Name                  | Kind              | Statements                   |
| --------------------- | ----------------- | ---------------------------- |
| `createTextEncoding`  | function (root)   | TV-25, TV-54                 |
| `calculateDigest`     | function (root)   | TV-4, TV-5                   |
| `deltaAllowed`        | function (root)   | TV-11                        |
| `acceptDelta`         | function (root)   | TV-12, TV-50                 |
| `CHAIN_POLICY`        | constant (root)   | TV-11, TV-12                 |
| `MAX_TEXT_BYTES`      | constant (root)   | TV-20                        |
| `CorruptContentError` | error (root)      | TV-10, TV-23, TV-80          |
| `CodecBusyError`      | error (root)      | TV-14                        |
| `TextEncodingService` | type (root)       | TV-6 to TV-9, TV-25          |
| `Frame`               | type (root)       | TV-1, TV-2, TV-25            |
| `ContentEncoding`     | type (root)       | TV-1, TV-24, TV-25           |
| `DeltaBase`           | type (root)       | TV-11, TV-25                 |
| `createTextStore`     | function (/store) | TV-43                        |
| `TextStoreService`    | type (/store)     | TV-29, TV-31, TV-35, TV-43   |
| `PreparedText`        | type (/store)     | TV-43, TV-58, TV-79          |
| `storedText`          | table (/db)       | TV-36 to TV-38, TV-44, TV-53 |
| `textScope`           | table (/db)       | TV-37, TV-38, TV-44          |

### Errors

| Error                 | Means                                                   | What changed | Statements          |
| --------------------- | ------------------------------------------------------- | ------------ | ------------------- |
| `RangeError`          | A text is not well-formed Unicode or is over the limit  | Nothing      | TV-5, TV-59         |
| `CorruptContentError` | Stored or given frames do not rebuild the expected text | Nothing      | TV-10, TV-23, TV-80 |
| `CodecBusyError`      | Codec capacity is exhausted; the refusal is transient   | Nothing      | TV-14, TV-68        |

### Configuration

None: no setting is read, and neither `createTextEncoding` nor `createTextStore` takes an argument.

## Required behavior

### Frames

The frame format is persisted by the consumers. Its interface specification is the `Frame` and `ContentEncoding` types in [`src/encoding/frame.types.ts`](src/encoding/frame.types.ts).

- **TV-1** A frame names its encoding: `raw`, `zstd` or `zstd-delta`.
- **TV-2** A `raw` payload is the text's UTF-8 bytes and may be empty (the empty text).
- **TV-46** A `zstd` payload is a zstd frame of the text's UTF-8 bytes.
- **TV-47** A `zstd-delta` payload is a zstd frame of the text's UTF-8 bytes with the base text's UTF-8 bytes as dictionary.
- **TV-48** A compressed payload is never empty.
- **TV-3** Every compressed payload is a single standard zstd frame ([RFC 8878](https://www.rfc-editor.org/rfc/rfc8878)) with no wrapper, so stored content stays readable without this package: any conforming decoder reads a `zstd` payload alone and a `zstd-delta` payload with the base text's UTF-8 bytes as a raw-content dictionary.

### Text validity and digest

- **TV-4** `calculateDigest(text)` is the lowercase hexadecimal SHA-256 of the text's UTF-8 bytes.
  Consumers persist it.
- **TV-5** If a text or base text is not well-formed Unicode or exceeds the [text limit](#bounds), `calculateDigest` throws, and `TextEncodingService`'s `encodeFull`, `encodeDelta` and `decodeFrom` reject with, `RangeError` and produce nothing.

### Encoding

- **TV-6** `encodeFull(text)` returns one frame that decodes alone to exactly the text.
- **TV-49** When compression does not make the text smaller, `encodeFull` returns a `raw` frame.
- **TV-7** `encodeDelta(text, baseText)` returns one `zstd-delta` frame that decodes to exactly the text given exactly the base text.

### Decoding

- **TV-8** `decodeChain(framesRootFirst, expectedDigest)` decodes the frames in order, each delta against the text decoded before it, and returns the text only when its digest equals `expectedDigest`.
- **TV-9** `decodeFrom(baseText, framesAfterBase, expectedDigest)` does the same starting from an already decoded ancestor.
- **TV-10** If a frame has an unknown encoding, a payload that is not a `Buffer`, an empty compressed payload or content that does not decode, or the result exceeds the text limit or fails the digest, the call fails with `CorruptContentError` and returns no text.
- **TV-80** If the chain given to `decodeChain` is empty or starts with a delta, the call fails with `CorruptContentError` and returns no text.
- **TV-23** If the decoded bytes are not well-formed UTF-8, the call fails with `CorruptContentError` and returns no text, even when they match `expectedDigest`; a decoded text is never repaired with replacement characters.

### Delta-chain admissibility

The consumer supplies the facts about the base (`depth`, `chainBytes`, `liveDependents`); this package only applies the policy to them.

- **TV-11** `deltaAllowed(base, textBytes, policy?)` is true only when the base has fewer live dependents than the policy allows, the new delta stays within the maximum depth, and rebuilding the new text, counted as `(depth + 2) × textBytes`, stays within the reconstruction cap.
- **TV-12** `acceptDelta(base, { textBytes, deltaBytes, fullBytes? }, policy?)` is true only when the chain's delta bytes stay within the chain factor times the text size, and the delta is either under a quarter of the text or smaller than the full frame.
- **TV-50** Without `fullBytes`, `acceptDelta` applies only the chain factor and the quarter condition.
  A caller therefore encodes the full frame only after a `false`, and that frame is both the comparison and the fallback.

### Codec admission

Constrained by [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).

- **TV-13** A metered call holds one process-wide permit for its whole duration: every frame, the digest check and the result.
- **TV-51** Encoding is metered when the text or base exceeds the admission threshold.
- **TV-52** Decoding is metered when any frame is compressed, or when a raw payload or the base exceeds the admission threshold.
- **TV-14** When every permit is held and the waiting queue is full, a further metered call is refused immediately with `CodecBusyError` and encodes or decodes nothing.
- **TV-15** `calculateDigest` and unmetered calls never wait for a permit.

### Package entries

- **TV-16** Every entry of the package loads through `import` from an ES module on Node 24.
- **TV-53** The `./db` tables and the store's executors use the same Drizzle declarations as `@offscreen/db`, so a consumer's foreign keys to `stored_text` and its queries type-check without casts. (analysis)
- **TV-25** The root entry, `@offscreen/text-versioning`, exports at runtime exactly `CHAIN_POLICY`, `CodecBusyError`, `CorruptContentError`, `MAX_TEXT_BYTES`, `acceptDelta`, `calculateDigest`, `createTextEncoding` and `deltaAllowed`.
  The types `ContentEncoding`, `DeltaBase`, `Frame` and `TextEncodingService` are part of the contract.
- **TV-54** `createTextEncoding()` gives the `TextEncodingService`; all that a process creates share its one admission limiter.
- **TV-45** Importing the root entry loads no database module; only `./store` and `./db` import `@offscreen/db` and `drizzle-orm` (inspection).
- **TV-43** `@offscreen/text-versioning/store` exports at runtime exactly `createTextStore`, which gives the `TextStoreService`; the types `PreparedText` and `TextStoreService` are part of the contract.
- **TV-44** `@offscreen/text-versioning/db` exports at runtime exactly `storedText` and `textScope`.

### Stored texts

Constrained by [data integrity](../../../docs/system/data-integrity.md#invariants) and [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
A scope is an id its consumer names: a story for Story Play, a collection for Document Collections.
Story Play's story lock and Document Collections' collection lock are the locks TV-27 asks for.

- **TV-78** Every store operation runs on the executor or transaction the caller gives it, and opens, commits or rolls back nothing itself.
- **TV-81** If the database fails or refuses a statement, the operation rejects with the database's error.
- **TV-27** A caller of `TextStoreService`'s `putTexts` or `eraseScope` holds, in the same transaction, a lock that serializes every write and erasure of that scope.
  The store's bounds (TV-61) and its erased check (TV-30) rely on it. (inspection)
- **TV-57** The store takes no lock that serializes the writers of a scope. (inspection)
- **TV-28** `prepareText(text, base?)` does no database work, so a caller can run it before taking its lock.
- **TV-58** Without a base, or with a base equal to the text, `prepareText` returns the text's digest, its size and its full frame.
- **TV-79** With another text as base, and that base's id, `prepareText` returns the text's digest, its size and a delta frame against it, and also the full frame unless the delta is under a quarter of the text.
- **TV-59** If a text or base text given to `prepareText` is invalid or over the limit (TV-5), it throws `RangeError`.
- **TV-29** `putTexts` stores each prepared text in its scope and returns the new ids in input order.
- **TV-60** `putTexts` creates the scope if needed.
- **TV-61** `putTexts` keeps a prepared delta only when the base is a live text of the same scope with the prepared base digest and `deltaAllowed` and `acceptDelta` admit it, counting dependents added earlier in the same call; otherwise it stores the full frame.
- **TV-62** A write never fails because a delta is refused.
- **TV-30** When the scope is erased, `putTexts` stores every given text already erased, with no frame and no base.
- **TV-63** When the scope is erased, `putTexts` reports the scope as erased.
- **TV-31** `readTexts` gives each requested id of the scope exactly one state: `present`, `erased`, `missing` or `corrupt`.
- **TV-64** A `present` text of `readTexts` comes with the exact text, which may be empty.
- **TV-65** `readTexts` gives `missing` when the scope holds no text of that id, including an id of another scope.
- **TV-66** `readTexts` gives `corrupt` when the text's chain is broken, starts with a delta, is longer than 33 rows or does not decode to its digest (TV-10, TV-23, TV-80).
- **TV-67** `readTexts` never returns a partial or repaired text.
- **TV-68** When codec capacity is exhausted, `readTexts` throws `CodecBusyError` and returns nothing.
- **TV-32** `readTexts` follows every chain the store has ever admitted: up to 32 deltas above a root, the deepest the chain policy allows now or allowed earlier.
- **TV-33** `findLiveTextsByDigest` gives, for each digest, the live text of the scope with that digest that was stored first (by creation, then id), and nothing for a digest with no live text.
- **TV-34** `isScopeErased` reports whether the scope is erased.
  A scope never written is not erased.
- **TV-35** `eraseScope` marks the scope erased, creating it if needed, then removes the frame and base of every text in it.
- **TV-69** After `eraseScope`, each text's id, scope, digest, size and erased state remain.
- **TV-70** Erasing an erased scope succeeds and changes nothing.
- **TV-71** `eraseScope` does no codec work.

## Services

What this section is: [service list](../../../.agents/rules/service-structure.md#the-service-list). A statement no row names holds for the package as a whole.

| Service               | Responsible for                                                                                              | Statements                                                                                     | May call              | Not its job               |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------- | ------------------------- |
| `TextEncodingService` | Compressing a text, making a delta against another, decoding and verifying a chain, within the memory permit | TV-1 to TV-3, TV-6 to TV-10, TV-13 to TV-15, TV-21, TV-23, TV-46 to TV-49, TV-51, TV-52, TV-80 | none                  | Storing anything          |
| `TextStoreService`    | Storing, reading and erasing the texts of one scope                                                          | TV-26, TV-28 to TV-35, TV-42, TV-55, TV-58 to TV-71, TV-76 to TV-79, TV-81                     | `TextEncodingService` | Locking the scope (TV-27) |

## Files

What this section is: [file list](../../../.agents/rules/service-structure.md#the-file-list).

| Folder      | Holds                                                                 | May import from   |
| ----------- | --------------------------------------------------------------------- | ----------------- |
| `./`        | The root entry and the codec's wiring                                 | `encoding/`       |
| `public/`   | The entry that has no folder of its own                               | `store/`          |
| `encoding/` | Frames: digest, compression, decoding, chain policy, the permit       | none              |
| `store/`    | Stored texts in PostgreSQL, built on the root codec, and their wiring | `./`, `encoding/` |

| File                                | Its job                                                                                             | Must not hold                                                                         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `index.ts`                          | The root export (TV-25)                                                                             | Anything that loads a database module, which is `public/store.index.ts`               |
| `public/store.index.ts`             | The `./store` export (TV-43)                                                                        | Wiring, which is `store/text-store.module.ts`                                         |
| `text-encoding.module.ts`           | `createTextEncoding`, and the one encoding service, so one permit limiter, of the process (TV-54)   | The store's wiring, which is `store/text-store.module.ts`: the root loads no database |
| `encoding/text-encoding.service.ts` | `TextEncodingService`: the zstd calls, chain replay and the permit queue                            | Which frames are metered or acceptable, which are the rules files                     |
| `encoding/content.rules.ts`         | Whether a text is valid, its UTF-8 length and its digest (TV-4, TV-5)                               | Compression settings, which are `encoding/compression.rules.ts`                       |
| `encoding/compression.rules.ts`     | The zstd settings of a full frame, a delta and a decode (TV-21)                                     | The zstd calls, which are the service                                                 |
| `encoding/frame.rules.ts`           | Whether a stored frame can be decompressed, and whether a reconstruction is metered (TV-10, TV-52)  | Delta admissibility, which is `encoding/chain-policy.rules.ts`                        |
| `encoding/chain-policy.rules.ts`    | `CHAIN_POLICY`, `deltaAllowed` and `acceptDelta` (TV-11, TV-12, TV-50)                              | Which base a text has, which the consumer decides                                     |
| `encoding/frame.types.ts`           | The frame, the text limit and the admission limits                                                  | The chain policy, which is `encoding/chain-policy.rules.ts`                           |
| `encoding/encoding.errors.ts`       | `CorruptContentError` and `CodecBusyError`                                                          | When they are thrown, which is the service and `encoding/frame.rules.ts`              |
| `store/text-store.service.ts`       | `TextStoreService`: preparing, storing, reading and erasing texts                                   | SQL, which is `store/stored-text.repository.ts`                                       |
| `store/stored-text.repository.ts`   | Every statement on the two tables, the recursive chain read included                                | Whether a delta is kept or a chain is readable, which is `store/chain.rules.ts`       |
| `store/chain.rules.ts`              | Whether a prepared delta is kept, and what a chain's rows say before decoding (TV-61, TV-31)        | Decoding, which is `store/text-store.service.ts`                                      |
| `store/stored-row.mapper.ts`        | Prepared texts to rows, and result rows to base facts and chains                                    | The decision which row to write, which is the service                                 |
| `store/read-memo.state.ts`          | The decoded texts one `readTexts` call keeps, within its byte bound (TV-76)                         | Reading or decoding, which is the service                                             |
| `store/store.types.ts`              | The shapes the store's operations take, read and give, and the longest chain a read follows (TV-42) | Table declarations, which are `store/stored-text.table.ts`                            |
| `store/text-store.module.ts`        | `createTextStore`                                                                                   | The encoding's instance, which is `text-encoding.module.ts`                           |
| `store/stored-text.table.ts`        | The two tables, also the `./db` export (TV-44)                                                      | Grants and triggers, which are the migrations of `@offscreen/db`                      |

## Owned data

The store is the authority for scopes and stored texts. The schema is [`src/store/stored-text.table.ts`](src/store/stored-text.table.ts) and the migrations of [`@offscreen/db`](../db/REQUIREMENTS.md).

| Data          | Kept until                                      | Erased by                                       | Statements                   |
| ------------- | ----------------------------------------------- | ----------------------------------------------- | ---------------------------- |
| `text_scope`  | Never deleted: kept for its consumer's lifetime | `eraseScope` marks it erased                    | TV-37 to TV-39, TV-73        |
| `stored_text` | Never deleted: kept for its consumer's lifetime | `eraseScope` removes its frame and base (TV-35) | TV-26, TV-36 to TV-39, TV-72 |

- **TV-26** A stored text has an id the store mints.
- **TV-55** A stored text belongs to exactly one scope, an id its consumer names.
- **TV-56** A stored text's id, scope, digest and size never change.
- **TV-36** Every delta base, and every consumer reference to a stored text, is a foreign key that includes the scope, so PostgreSQL refuses a reference to a text of another scope.
- **TV-37** Whichever role issues the change, PostgreSQL admits no change to a live text but its erasure: frame and base removed, every other column unchanged.
- **TV-72** PostgreSQL admits no change to an erased text, whichever role issues it.
- **TV-73** Whichever role issues the change, PostgreSQL admits no change to a scope but setting its erased mark once; the mark is never cleared.
- **TV-74** PostgreSQL never admits a live text into an erased scope, whichever role inserts it, even from a writer that holds no lock.
- **TV-38** The application runtime role cannot delete or truncate scopes or stored texts.
- **TV-39** Scopes and stored texts are kept for their consumer's lifetime.
  Nothing is deleted; erasure follows [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure). (inspection)

## Invariants

- **TV-17** A returned text is exactly the text that was encoded: decoding never returns a text that failed digest verification, and never a partial text.
- **TV-18** The codec performs no I/O and holds no state other than the admission limiter (inspection).
- **TV-40** Erasure is never undone: no operation revives an erased text, gives its id to another text or returns its text.
- **TV-75** Digest reuse (TV-33) never returns an erased text.
- **TV-41** Nothing crosses a scope.
  No delta base, digest reuse or read reaches a text of another scope.
- **TV-19** Changing the chain policy, the admission policy or the encoder's compression settings never changes the frame format and never makes a stored frame undecodable.
- **TV-24** An encoding name, once written, keeps its meaning: a different payload format takes a new name, and decoding keeps accepting every name ever written.

## Bounds

- **TV-20** **Limit:** a text is at most `MAX_TEXT_BYTES`, 8 MiB of UTF-8, on encoding and on decoding.
  It is at least the largest text a consumer stores: a document body ([DC-84](../../platform/document-collections/REQUIREMENTS.md#bounds)) and a working file in [Story Play](../../domain/story-play/REQUIREMENTS.md#bounds), both 8 MiB.
- **TV-21** **Limit:** decoding never uses a window larger than 128 MiB (2^27).
  A frame that requires more fails as corrupt instead of allocating.
- **TV-42** **Limit:** `readTexts` reads at most 33 rows per chain.
- **TV-76** **Limit:** `readTexts` holds at most 64 MiB of decoded ancestors per call.
- **TV-77** **Limit:** the number of database statements `readTexts` issues does not grow with the number of ids.
- **Policy:** maximum chain depth, reconstruction cap, chain factor and dependents per base: `CHAIN_POLICY` in [`src/encoding/chain-policy.rules.ts`](src/encoding/chain-policy.rules.ts). A consumer may pass its own policy.
- **Policy:** admission threshold, permits and queue length: `DEFAULT_ADMISSION` in [`src/encoding/frame.types.ts`](src/encoding/frame.types.ts).

## Best effort

- **TV-22** A delta is attempted to be much smaller than the full text when the base and the text share content.
  A poor delta is permitted: `acceptDelta` lets the consumer store a full frame instead, and delta size never affects correctness.

## Concerns

| Concern                   | Answer                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | TV-37, TV-38; who may read or erase a text is the consumers' question.                                                                      |
| Untrusted input           | TV-5, TV-10, TV-21, TV-23, TV-59                                                                                                            |
| Secrets and personal data | TV-35, TV-39; texts are private content, kept out of telemetry by [privacy](../../../docs/system/privacy-and-data-lifecycle.md#invariants). |
| Concurrent calls          | TV-13, TV-14, TV-27, TV-57, TV-74                                                                                                           |
| Repetition and retry      | TV-29, TV-70                                                                                                                                |
| A dependency fails        | TV-14, TV-68, TV-78, TV-81                                                                                                                  |
| Atomicity                 | TV-78                                                                                                                                       |
| Retention and erasure     | TV-35, TV-39, TV-69                                                                                                                         |
| Telemetry                 | None: the package writes no log, metric or trace.                                                                                           |
| Paid or external calls    | None: it compresses in process and calls only the caller's PostgreSQL.                                                                      |

## Not required

- Deciding which earlier text is a delta's base or is reused, what a text means, who may read it, and how writers of a scope are serialized: the consumers ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)).
- Authorization, and any I/O in the codec entry.
- When erasure may happen, and erasing one text while others stay: no consumer needs it yet. Its mechanism is recorded with [DC-66](../../platform/document-collections/REQUIREMENTS.md), which will use it.
- Derived copies of stored text, such as search projections: their owners keep them and dispose of them ([DC-67](../../platform/document-collections/REQUIREMENTS.md#invariants)).
- Byte-identical frames for the same input across versions or settings. A stored text is identified by its id and checked by its digest, never by its payload bytes.
- Bounding memory the caller holds (texts, frames, results), the inputs of waiting callers, unmetered calls, or a caller's operation that makes several codec calls. Such an operation takes a permit per call and can be refused partway through; the consumer bounds it.

## Open questions

None: every statement agrees with the source.
