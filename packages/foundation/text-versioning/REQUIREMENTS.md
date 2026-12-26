# packages/foundation/text-versioning requirements

- **ID prefix:** `TV`
- **Kind:** server package
- **Owns:** the frame format of versioned text, exact digest-verified reconstruction, delta-chain admissibility, the per-process bound on codec work, and the persistence of versioned text: scoped stored texts, their frames and delta relationships, bounded reconstruction, integrity states and whole-scope erasure.
- **Does not own:** what a stored text means, who may read it, which earlier text is reused or is a delta base, how writers are serialized or when erasure happens ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)); connections and transactions ([`@offscreen/db`](../db/REQUIREMENTS.md)).

## Purpose

Text Versioning keeps texts and their versions: whole, or as the difference from an earlier one.
A codec turns a text into its stored form and back; a store keeps these forms in PostgreSQL, inside the transactions of its consumers.
Consumers: `@offscreen/document-collections` (document bodies), `@offscreen/story-play` (passages, working files, tool results), `@offscreen/model-execution` (inputs and results of calls), the API (recognizes the busy error), `tools/db-migrations` (`./db`).

## Promises

An owner is here a story or a collection: whatever a consumer names as the scope of its texts.

- **TV-P1** **What was written comes back.** A text is read exactly as it was stored, to the last character, however many versions lie between. One that is damaged, missing or erased is reported as that, and is never repaired, shortened or shown as empty.
  For: [history is exact and persistent](../../../docs/product/foundations/vision.md#history-is-exact-and-persistent), [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-76), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-164).
- **TV-P2** **A stored text stays as it is until it is erased.** The database itself refuses every other change to it, and refuses to let the applications delete one.
  For: [history is exact and persistent](../../../docs/product/foundations/vision.md#history-is-exact-and-persistent), [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-154).
- **TV-P3** **What must go is gone.** When a story or a collection is erased, the content of all its texts goes, in every version, also where only a difference was kept. None comes back, and what arrives later is not kept either. What was not erased stays whole. Erasing one text while the others of its owner stay is not built yet.
  For: [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [erasure is not undone](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [Document Collections](../../platform/document-collections/REQUIREMENTS.md#erasure) (DC-66, DC-138, DC-139), [Story Play](../../domain/story-play/REQUIREMENTS.md#erasure) (SP-130, SP-204).
- **TV-P4** **Texts of two owners never mix.** Every story and every collection has texts of its own, also when two hold the same words. None reads or builds on a text of another, and erasing one leaves the other whole. No refusal by this package repeats the words of a text.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [a deletion never deletes another participant's history](../../../docs/product/policies/privacy-and-data.md#requests-about-personal-data), [nothing passes between forks](../../../docs/system/data-integrity.md#required-behavior), [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **TV-P5** **Old texts stay readable.** A text stored by an earlier build is read by every later one, whatever changes in how new texts are stored.
  For: [history is exact and persistent](../../../docs/product/foundations/vision.md#history-is-exact-and-persistent), [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-70).
- **TV-P6** **Many versions take little room.** A new version of a text usually takes only the room of what changed, and never more than the text itself.
  For: [the store is never exhausted](../../../docs/system/performance-and-capacity.md#purpose), [Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md).
- **TV-P7** **Large texts cannot bring a process down.** A text over 8 MiB is refused, never cut. Large texts are worked on a few at a time, some wait, and the rest are told at once to come back later, with nothing half done. The number of versions behind a text that must be read with it has an end.
  For: [submitted input is size-bounded](../../../docs/system/performance-and-capacity.md#admission-and-bounds), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-81, DC-84).
- **TV-P8** **One store for every package.** Every server-side package stores, reads and erases texts through the same few operations. They run inside its own transaction, so its texts and its other changes are kept together or not at all, and the slow part can be done before that.
  For: [commits](../../../docs/system/data-integrity.md#invariants), [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-67), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-130), [Model Execution](../../ai/model-execution/REQUIREMENTS.md) (MEX-2).

## Interface

### Offers

The package has three entries: the root (the codec, storage-free), `./store` and `./db`.

| Name                  | Kind              | Statements                   |
| --------------------- | ----------------- | ---------------------------- |
| `createTextEncoding`  | function (root)   | TV-25, TV-54                 |
| `calculateDigest`     | function (root)   | TV-4, TV-5                   |
| `deltaAllowed`        | function (root)   | TV-11                        |
| `acceptDelta`         | function (root)   | TV-12                        |
| `CHAIN_POLICY`        | constant (root)   | TV-11, TV-12                 |
| `MAX_TEXT_BYTES`      | constant (root)   | TV-20                        |
| `CorruptContentError` | error (root)      | TV-10, TV-23, TV-80          |
| `CodecBusyError`      | error (root)      | TV-14                        |
| `TextEncodingService` | type (root)       | TV-6 to TV-9, TV-25          |
| `Frame`               | type (root)       | TV-1, TV-2, TV-25            |
| `ContentEncoding`     | type (root)       | TV-1, TV-24, TV-25           |
| `DeltaBase`           | type (root)       | TV-11, TV-25                 |
| `createTextStore`     | function (/store) | TV-43                        |
| `TextStoreService`    | type (/store)     | TV-27 to TV-35, TV-43, TV-82 |
| `PreparedText`        | type (/store)     | TV-43, TV-58, TV-79          |
| `storedText`          | table (/db)       | TV-36 to TV-38, TV-44, TV-53 |
| `textScope`           | table (/db)       | TV-37, TV-38, TV-44          |

### Errors

| Error                 | Means                                                   | What changed | Statements          |
| --------------------- | ------------------------------------------------------- | ------------ | ------------------- |
| `RangeError`          | A text is not well-formed Unicode or is over the limit  | Nothing      | TV-5                |
| `CorruptContentError` | Stored or given frames do not rebuild the expected text | Nothing      | TV-10, TV-23, TV-80 |
| `CodecBusyError`      | Codec capacity is exhausted; the refusal is transient   | Nothing      | TV-14, TV-68        |

### Configuration

None: no setting is read, and neither `createTextEncoding` nor `createTextStore` takes an argument.

## Required behavior

### Frames

The frame format is persisted by the consumers. Its interface specification is the `Frame` and `ContentEncoding` types in [`src/encoding/frame.types.ts`](src/encoding/frame.types.ts).

- **TV-1** A frame names its encoding: `raw`, `zstd` or `zstd-delta`.
  Without it, nobody could tell later how to read it. (for TV-P5)
- **TV-2** A `raw` payload is the text's UTF-8 bytes and may be empty (the empty text). (for TV-P1, TV-P5)
- **TV-3** A compressed payload is one standard zstd frame ([RFC 8878](https://www.rfc-editor.org/rfc/rfc8878)) of the text's UTF-8 bytes, without a wrapper, that any conforming decoder reads: `zstd` alone, `zstd-delta` with the base text's UTF-8 bytes as raw-content dictionary.
  Without it, another version of the compression library might not read what this one wrote. (for TV-P5)

### Text validity and digest

- **TV-4** `calculateDigest(text)` is the lowercase hexadecimal SHA-256 of the text's UTF-8 bytes.
  Consumers persist it. (for TV-P1)
- **TV-5** If a text or base text is not well-formed Unicode or exceeds the [text limit](#bounds), `calculateDigest` throws, and `encodeFull`, `encodeDelta`, `decodeFrom` and `prepareText` reject with, a `RangeError` and produce nothing.
  Without it, half a character would come back as another one. (for TV-P1, TV-P7)

### Encoding

- **TV-6** `encodeFull(text)` returns one frame that decodes alone to exactly the text. (for TV-P1)
- **TV-49** When compression does not make the text smaller, `encodeFull` returns a `raw` frame. (for TV-P6)
- **TV-7** `encodeDelta(text, baseText)` returns one `zstd-delta` frame that decodes to exactly the text given exactly the base text. (for TV-P1, TV-P6)

### Decoding

- **TV-8** `decodeChain(framesRootFirst, expectedDigest)` decodes the frames in order, each delta against the text decoded before it, and returns the text only when its digest equals `expectedDigest`. (for TV-P1)
- **TV-9** `decodeFrom(baseText, framesAfterBase, expectedDigest)` does the same starting from an already decoded ancestor.
  Without it, every version read with others would be decoded from its first ancestor again. (for TV-P7)
- **TV-10** If a frame has an unknown encoding, a payload that is not a `Buffer`, an empty compressed payload or content that does not decode, or the result exceeds the text limit or fails the digest, the call fails with `CorruptContentError` and returns no text. (for TV-P1)
- **TV-80** If the chain given to `decodeChain` is empty or starts with a delta, the call fails with `CorruptContentError` and returns no text. (for TV-P1)
- **TV-23** If the decoded bytes are not well-formed UTF-8, the call fails with `CorruptContentError` and returns no text, even when they match `expectedDigest`; a decoded text is never repaired with replacement characters. (for TV-P1)

### Delta-chain admissibility

The consumer supplies the facts about the base (`depth`, `chainBytes`, `liveDependents`); this package only applies the policy to them.

- **TV-11** `deltaAllowed(base, textBytes, policy?)` is true only when the base has fewer live dependents than the policy allows, the new delta stays within the maximum depth, and rebuilding the new text, counted as `(depth + 2) × textBytes`, stays within the reconstruction cap.
  Without it, reading one text could mean decoding a line of others without end. (for TV-P7)
- **TV-12** `acceptDelta(base, { textBytes, deltaBytes, fullBytes? }, policy?)` is true only when the chain's delta bytes stay within the chain factor times the text size, and the delta is either under a quarter of the text or, where `fullBytes` is given, smaller than the full frame. (for TV-P6)

### Codec admission

Constrained by [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).

- **TV-13** A metered call holds one process-wide permit for its whole duration: every frame, the digest check and the result. (for TV-P7)
- **TV-51** Encoding is metered when the text or base exceeds the admission threshold. (for TV-P7)
- **TV-52** Decoding is metered when any frame is compressed, or when a raw payload or the base exceeds the admission threshold.
  Without it, a small frame that unfolds into a large text would not count. (for TV-P7)
- **TV-14** When every permit is held and the waiting queue is full, a further metered call is refused immediately with `CodecBusyError` and encodes or decodes nothing. (for TV-P7)
- **TV-15** `calculateDigest` and unmetered calls never wait for a permit.
  Without it, storing a small text could be refused because large ones are at work. (for TV-P7)

### Package entries

- **TV-25** The root entry, `@offscreen/text-versioning`, exports to an ES module at runtime exactly `CHAIN_POLICY`, `CodecBusyError`, `CorruptContentError`, `MAX_TEXT_BYTES`, `acceptDelta`, `calculateDigest`, `createTextEncoding` and `deltaAllowed`.
  The types `ContentEncoding`, `DeltaBase`, `Frame` and `TextEncodingService` are part of the contract. (for TV-P8)
- **TV-43** `@offscreen/text-versioning/store` exports to an ES module at runtime exactly `createTextStore`, which gives the `TextStoreService`; the types `PreparedText` and `TextStoreService` are part of the contract. (for TV-P8)
- **TV-44** `@offscreen/text-versioning/db` exports to an ES module at runtime exactly `storedText` and `textScope`. (for TV-P8)
- **TV-53** The `./db` tables and the store's executors use the same Drizzle declarations as `@offscreen/db`, so a consumer's foreign keys to `stored_text` and its queries type-check without casts. (analysis) (for TV-P8)
- **TV-54** `createTextEncoding()` gives the `TextEncodingService`; all that a process creates, those inside its stores included, share one admission limiter.
  Without it, each consumer would add its own share of memory. (for TV-P7)
- **TV-45** The root entry does no I/O and importing it loads no database module; only `./store` and `./db` import `@offscreen/db` and `drizzle-orm`. (inspection) (no reason found)

### Stored texts

Constrained by [data integrity](../../../docs/system/data-integrity.md#invariants) and [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
A scope is an id its consumer names: a story for Story Play and Model Execution, a collection for Document Collections.
Story Play's story lock and Document Collections' collection lock are the locks TV-27 asks for.

- **TV-78** Every store operation runs on the executor or transaction the caller gives it, and opens, commits or rolls back nothing itself. (for TV-P8)
- **TV-81** If the database fails or refuses a statement, the operation rejects with the database's error.
  Without it, a text that was not stored would pass for a stored one. (for TV-P8)
- **TV-27** A caller of `TextStoreService`'s `putTexts` or `eraseScope` holds, in the same transaction, a lock that serializes every write and erasure of that scope. (inspection)
  Without it, writers at the same moment could pass the limits of a chain (TV-61), or fail instead of storing an erased text (TV-30). (for TV-P3, TV-P7)
- **TV-57** The store takes no lock that serializes the writers of a scope. (inspection)
  Without it, two packages could wait for each other for good, because the [order of locks](../../../docs/system/data-integrity.md#invariants) does not know that lock. (for TV-P8)
- **TV-28** `prepareText(text, base?)` does no database work, so a caller can run it before taking its lock. (for TV-P8)
- **TV-58** Without a base, or with a base equal to the text, `prepareText` returns the text's digest, its size and its full frame. (for TV-P8)
- **TV-79** With another text as base, and that base's id, `prepareText` returns the text's digest, its size and a delta frame against it, and also the full frame unless the delta is under a quarter of the text.
  Without the full frame, a delta that is not kept would be compressed again while others wait for the lock. (for TV-P6, TV-P8)
- **TV-29** `putTexts` stores each prepared text in its scope, which it creates if needed, under a new id that the store mints, and returns the ids in input order. (for TV-P8)
- **TV-61** `putTexts` keeps a prepared delta only when the base is a live text of the same scope with the prepared base digest and `deltaAllowed` and `acceptDelta` admit it, counting dependents added earlier in the same call; otherwise it stores the full frame.
  Without it, a difference from the wrong text could be kept, and never be read. (for TV-P1, TV-P4)
- **TV-30** When the scope is erased, `putTexts` stores every given text already erased, with no frame and no base. (for TV-P3)
- **TV-63** When the scope is erased, `putTexts` reports the scope as erased.
  Without it, a caller would go on working with the text, and could send it to a supplier. (for TV-P3)
- **TV-31** `readTexts` gives each requested id of the scope exactly one state, `present`, `erased`, `missing` or `corrupt`, and a text only with `present`. (for TV-P1)
- **TV-64** A `present` text of `readTexts` comes with the exact text, which may be empty. (for TV-P1)
- **TV-65** `readTexts` gives `missing` when the scope holds no text of that id, including an id of another scope. (for TV-P1, TV-P4)
- **TV-66** `readTexts` gives `corrupt` when the text's chain is broken, starts with a delta, is longer than 33 rows or does not decode to its digest (TV-10, TV-23, TV-80).
  The other texts of the same call are read. (for TV-P1)
- **TV-68** If codec capacity is exhausted, `prepareText`, `putTexts` and `readTexts` reject with `CodecBusyError`, and no text is stored or returned.
  Without it, a busy moment would look like a damaged text. (for TV-P1, TV-P7)
- **TV-32** `readTexts` follows every chain the store has ever admitted: up to 32 deltas above a root, the deepest the chain policy allows now or allowed earlier. (for TV-P5)
- **TV-33** `findLiveTextsByDigest` gives, for each digest, the live text of the scope with that digest that was stored first (by creation, then id), and nothing for a digest with no live text.
  Without it, a consumer that stores the same words again, such as a restored document, could not use the text that is there. (for TV-P6)
- **TV-34** `isScopeErased` reports whether the scope is erased.
  A scope never written is not erased.
  Without it, work for an erased story would start and be paid for. (for TV-P3)

### Erasure

Constrained by [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **TV-35** `eraseScope` marks the scope erased, creating it if needed, then removes the frame and base of every text in it. (for TV-P3)
- **TV-69** After `eraseScope`, each text's id, scope, digest, size and erased state remain.
  Without it, an erased text would read as one that never was. (for TV-P1)
- **TV-70** Erasing an erased scope succeeds and changes nothing.
  Without it, an erasure whose answer was lost could not be asked for again. (for TV-P3)
- **TV-71** `eraseScope` does no codec work.
  Without it, a busy process or a damaged text could stop an erasure. (for TV-P3)
- **TV-82** The store can erase chosen texts of a scope: it removes their frames and bases, as `eraseScope` does for all of them, and the scope itself is not erased. (not built) (for TV-P3)
- **TV-83** After some texts of a scope are erased, every other text of it reads back exactly, also one stored as the difference from an erased one. (not built) (for TV-P1, TV-P3)

## Services

What this section is: [service list](../../../.agents/rules/service-structure.md#the-service-list). A statement no row names holds for the package as a whole.

| Service               | Responsible for                                                                                              | Statements                                                                                                 | May call              | Not its job               |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------- |
| `TextEncodingService` | Compressing a text, making a delta against another, decoding and verifying a chain, within the memory permit | TV-1 to TV-3, TV-5 to TV-10, TV-13 to TV-15, TV-21, TV-23, TV-49, TV-51, TV-52, TV-80                      | none                  | Storing anything          |
| `TextStoreService`    | Storing, reading and erasing the texts of one scope                                                          | TV-28 to TV-35, TV-42, TV-55, TV-58, TV-61, TV-63 to TV-66, TV-68 to TV-71, TV-76 to TV-79, TV-81 to TV-83 | `TextEncodingService` | Locking the scope (TV-27) |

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
| `encoding/chain-policy.rules.ts`    | `CHAIN_POLICY`, `deltaAllowed` and `acceptDelta` (TV-11, TV-12)                                     | Which base a text has, which the consumer decides                                     |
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
| `stored_text` | Never deleted: kept for its consumer's lifetime | `eraseScope` removes its frame and base (TV-35) | TV-36 to TV-39, TV-55, TV-72 |

- **TV-55** A stored text belongs to exactly one scope, an id its consumer names. (for TV-P4)
- **TV-36** Every delta base, and every consumer reference to a stored text, is a foreign key that includes the scope, so PostgreSQL refuses a reference to a text of another scope. (for TV-P4)
- **TV-37** Whichever role issues the change, PostgreSQL admits no change to a live text but its erasure: frame and base removed, every other column unchanged. (for TV-P2)
- **TV-72** PostgreSQL admits no change to an erased text, whichever role issues it. (for TV-P3)
- **TV-73** Whichever role issues the change, PostgreSQL admits no change to a scope but setting its erased mark once; the mark is never cleared. (for TV-P3)
- **TV-74** PostgreSQL never admits a live text into an erased scope, whichever role inserts it, even from a writer that holds no lock. (for TV-P3)
- **TV-38** The application runtime role cannot delete or truncate scopes or stored texts. (for TV-P2)
- **TV-39** Scopes and stored texts are kept for their consumer's lifetime: the package deletes none, and erasure follows [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure). (inspection) (for TV-P2)

## Invariants

- **TV-18** Between two calls the package holds no state but the admission limiter. (inspection)
  Without it, an erased text could still be handed out from memory. (for TV-P3)
- **TV-40** Erasure is never undone: no operation revives an erased text, gives its id to another text or returns its text. (for TV-P3)
- **TV-41** Nothing crosses a scope.
  No delta base, digest reuse, read or erasure reaches a text of another scope. (for TV-P4)
- **TV-84** No error that the package itself raises holds the words of a text. (inspection)
  Without it, private words would reach the logs with an ordinary refusal. (for TV-P4)
- **TV-19** Changing the chain policy, the admission policy or the encoder's compression settings never changes the frame format and never makes a stored frame undecodable. (for TV-P5)
- **TV-24** An encoding name, once written, keeps its meaning: a different payload format takes a new name, and decoding keeps accepting every name ever written. (for TV-P5)

## Bounds

- **TV-20** **Limit:** a text is at most `MAX_TEXT_BYTES`, 8 MiB of UTF-8, on encoding and on decoding.
  It is at least the largest text a consumer stores: a document body ([DC-84](../../platform/document-collections/REQUIREMENTS.md#bounds)) and a working file in [Story Play](../../domain/story-play/REQUIREMENTS.md#bounds), both 8 MiB. (for TV-P7)
- **TV-21** **Limit:** decoding never uses a window larger than 128 MiB (2^27).
  A frame that requires more fails as corrupt instead of allocating. (for TV-P7)
- **TV-42** **Limit:** `readTexts` reads at most 33 rows per chain. (for TV-P7)
- **TV-76** **Limit:** `readTexts` holds at most 64 MiB of decoded ancestors per call. (for TV-P7)
- **TV-77** **Limit:** the number of database statements `readTexts` issues does not grow with the number of ids. (for TV-P7)

| Policy value                                                                                                       | Value                                                                           | Serves                       |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ---------------------------- |
| Maximum chain depth, reconstruction cap, chain factor, dependents per base; a caller of the codec may pass its own | `CHAIN_POLICY` in [`chain-policy.rules.ts`](src/encoding/chain-policy.rules.ts) | TV-11, TV-12, TV-61          |
| Admission threshold, permits and queue length                                                                      | `DEFAULT_ADMISSION` in [`frame.types.ts`](src/encoding/frame.types.ts)          | TV-13 to TV-15, TV-51, TV-52 |

## Best effort

- **TV-22** A delta is attempted to be much smaller than the full text when the base and the text share content.
  A poor delta is permitted: `acceptDelta` lets the consumer store a full frame instead, and delta size never affects correctness. (for TV-P6)

## Concerns

| Concern                   | Answer                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| Authorization             | TV-37, TV-38; who may read or erase a text is the consumers' question.                                 |
| Untrusted input           | TV-5, TV-10, TV-20, TV-21, TV-23                                                                       |
| Secrets and personal data | TV-18, TV-35, TV-84; an error of the database is another matter ([Open questions](#defects-to-fix)).   |
| Concurrent calls          | TV-13, TV-14, TV-27, TV-57, TV-74                                                                      |
| Repetition and retry      | TV-70; `putTexts` called twice stores twice, so whoever repeats a command sees to it that it does not. |
| A dependency fails        | TV-14, TV-68, TV-78, TV-81                                                                             |
| Atomicity                 | TV-78                                                                                                  |
| Retention and erasure     | TV-35, TV-39, TV-69, TV-82, TV-83                                                                      |
| Telemetry                 | None: the package writes no log, metric or trace.                                                      |
| Paid or external calls    | None: it compresses in process and calls only the caller's PostgreSQL.                                 |

## Not required

- Deciding which earlier text is a delta's base or is reused, what a text means, who may read it, and how writers of a scope are serialized: the consumers ([Document Collections](../../platform/document-collections/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md)).
- Authorization: the consumers.
- When erasure may happen, and who may ask for it: the consumers; for the whole system [it is open](../../../docs/system/privacy-and-data-lifecycle.md#not-required).
- Finding the same words in another story or collection, such as in a copy: this package knows only the scope that it is asked about. Which copies must go with an original is a [question of Document Collections](../../platform/document-collections/REQUIREMENTS.md#questions-for-the-owner).
- Derived copies of stored text, such as search projections: their owners keep them and dispose of them ([DC-67](../../platform/document-collections/REQUIREMENTS.md#invariants)).
- Byte-identical frames for the same input across versions or settings. A stored text is identified by its id and checked by its digest, never by its payload bytes.
- Bounding memory the caller holds (texts, frames, results), the inputs of waiting callers, unmetered calls, or a caller's operation that makes several codec calls. Such an operation takes a permit per call and can be refused partway through; the consumer bounds it.

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** only all texts of a story or a collection can be erased, not one of them. [Document Collections](../../platform/document-collections/REQUIREMENTS.md#erasure) needs one: when a single text has to go, and when part of an erased collection stays for a story that uses it. The database would already let one be erased, but every version kept as the difference from it could then no longer be read. TV-37 also refuses to store such a version anew in its place. Decides: the tech lead, how. Waits: TV-P3, TV-82, TV-83.
- **Defect:** when the database refuses a statement, its error can hold the words of the text that was being stored. It is a defect of [db](../db/REQUIREMENTS.md#open-questions) (DB-67) for every package.

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** how much can one read cost at most? The limits of a chain count the size of the new text only (TV-11), so a short text that was cut from one of 8 MiB is kept as a difference, and reading it reads the long one too. Nor does anything here limit how many texts one call asks for, and it holds the stored form of all of them at once, with their ancestors. Recommended: count the size of the root as well, and state who limits the number. Decides: the tech lead. Waits: TV-P7, TV-11, TV-61.
- **Needs clarification:** who needs the digest and the size of an erased text? The [system](../../../docs/system/privacy-and-data-lifecycle.md#erasure) permits them to remain, but whoever can read the database and guesses a short text could check the guess with the digest. Only the id and the state are needed to say that a text was erased. Recommended: remove both unless a consumer needs them. Decides: the tech lead. Waits: TV-69.
- **Needs clarification:** who uses the codec without the store? No package calls `createTextEncoding`, `deltaAllowed` or `acceptDelta`, reads `CHAIN_POLICY` or passes a policy of its own; `MAX_TEXT_BYTES` is read only by a test of Document Collections. So nobody was found either who needs a root entry that loads no database module. Recommended: ask it of each when the next consumer comes, and remove none before that. Decides: the tech lead; the owner before one is removed. Waits: TV-25, TV-45.
- **Needs clarification:** what goes wrong when more than 16 texts are built on one, or when a later one of several equal texts is found instead of the first? No reason was found for either. Decides: the tech lead. Waits: TV-11, TV-33.
