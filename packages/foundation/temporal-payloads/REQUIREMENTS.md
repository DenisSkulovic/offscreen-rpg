# packages/foundation/temporal-payloads requirements

- **ID prefix:** `TP`
- **Kind:** server package
- **Owns:** the one Temporal data converter of every Client and Worker (payload encryption, encrypted failure text, large payloads moved to object storage), the key ring and its configuration, the persisted payload formats and the objects it stores.
- **Does not own:** key custody and rotation ([security boundaries](../../../docs/system/security-boundaries.md#secrets-and-credentials)), the bucket and its lifecycle ([object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md)), workflow and activity code ([Worker](../../../apps/worker/REQUIREMENTS.md)).

## Purpose

Temporal Payloads keeps story content out of Temporal: everything a Client or Worker hands to Temporal is encrypted before it leaves the process, and a payload too large for workflow history goes to object storage ([no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [durable execution never holds secrets](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
Consumers: the API's Temporal Client, the Worker's Client and Worker, the release build of its workflow bundle, and the durable-execution tests of Story Play and the API.

## Interface

### Offers

| Name                   | Kind     | Statements          |
| ---------------------- | -------- | ------------------- |
| `createDataConverter`  | function | TP-15, TP-16, TP-24 |
| `failureConverterPath` | constant | TP-9, TP-24         |
| `KeyRing`              | class    | TP-3, TP-24, TP-25  |
| `readKeyRing`          | function | TP-1, TP-2, TP-24   |

### Errors

| Error                                                                           | Means                                                          | What changed                              | Statements         |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------- | ------------------ |
| `Error` `Invalid payload key configuration: PAYLOAD_CODEC_KEYS`                 | The variable holds no valid key ring                           | Nothing                                   | TP-2               |
| `Error` from `new KeyRing`                                                      | A key id, a key length or a repeated id is wrong               | Nothing                                   | TP-3, TP-25        |
| `Error` from `createDataConverter`                                              | The namespace is not allowed                                   | Nothing                                   | TP-16              |
| `PayloadDecodeError`, a non-retryable `ApplicationFailure`                      | A payload or its stored object cannot be decrypted or verified | Nothing                                   | TP-6, TP-12, TP-31 |
| `PayloadTooLargeError`, a non-retryable `ApplicationFailure`                    | An encrypted payload exceeds the object storage ceiling        | Objects stored earlier in the call remain | TP-14              |
| The `ObjectStorageError` of [object storage](../object-storage/REQUIREMENTS.md) | Storage failed in a way that may pass                          | Objects stored earlier in the call remain | TP-13              |

### Configuration

| Setting                | Required | Checked by                | Statements  |
| ---------------------- | -------- | ------------------------- | ----------- |
| `PAYLOAD_CODEC_KEYS`   | Yes      | `readKeyRing`             | TP-1, TP-2  |
| `keyRing`              | Yes      | the `KeyRing` constructor | TP-3, TP-25 |
| `claimCheck.storage`   | Yes      | the compiler              | TP-15       |
| `claimCheck.namespace` | Yes      | `createDataConverter`     | TP-16       |

## Required behavior

### Configuration

The format of the variable is in [`src/key-ring.schema.ts`](src/key-ring.schema.ts).

- **TP-1** `readKeyRing(env)` returns the key ring in `PAYLOAD_CODEC_KEYS`: a current key and any previous keys, each an id and 32 key bytes.
- **TP-2** If `PAYLOAD_CODEC_KEYS` is missing or does not hold a valid key ring, `readKeyRing` throws an error that names the variable and contains none of its value.
- **TP-3** `new KeyRing(ring)` refuses a key id that is not 1 to 64 characters of `A-Z a-z 0-9 . _ -`, a key that is not 32 bytes and two keys with the same id.
- **TP-25** The error of a refused key ring contains no key bytes.

### Encryption

- **TP-4** Every payload the converter encodes is encrypted with AES-256-GCM under the ring's current key, with a fresh random 96-bit nonce.
- **TP-26** An encrypted payload is labelled with its key's id, which is authenticated with the ciphertext.
- **TP-27** An encoded payload contains none of the plaintext, and two encodings of the same payload differ.
- **TP-5** Decoding a payload encrypted under any key in the ring returns exactly the original payload, so a ring that keeps the previous keys decodes everything written before a rotation.
- **TP-6** If the payload's key id is not in the ring, or its bytes or key id were altered, decoding fails with the non-retryable `PayloadDecodeError`.
- **TP-28** A `PayloadDecodeError` contains no payload content and no key material.
- **TP-7** A payload not labelled as encrypted passes decoding unchanged.

### Failures

- **TP-8** Failure messages and stack traces are encoded with the payloads, so they reach Temporal encrypted and decode back exactly.
- **TP-9** The module at `failureConverterPath` loads inside the workflow sandbox, so a Worker bundles workflows with it.

### Large payloads

Constrained by [size-bounded input](../../../docs/system/performance-and-capacity.md#required-behavior).

- **TP-10** An encrypted payload larger than the claim threshold is written to object storage and replaced by a reference holding only its digest and size.
- **TP-29** An encrypted payload at or under the claim threshold stays inline.
- **TP-30** An object that already exists under the same key is accepted.
- **TP-11** Decoding a reference reads its object with the referenced size as the read limit and returns the original payload.
- **TP-31** If the object's size or digest differs from the reference, or the reference is malformed, decoding fails with `PayloadDecodeError`.
- **TP-12** If the referenced object is missing, decoding fails with `PayloadDecodeError`.
- **TP-13** If object storage fails otherwise, encoding or decoding fails with the storage error, which is retryable: the task retries.
- **TP-32** No reference is emitted before its object is written.
- **TP-14** If an encrypted payload exceeds the object storage ceiling, encoding fails with the non-retryable `PayloadTooLargeError` before anything is written.

### Assembly

The options are the parameter type of `createDataConverter` in [`src/data-converter.module.ts`](src/data-converter.module.ts).

- **TP-15** `createDataConverter({ keyRing, claimCheck: { storage, namespace } })` returns a data converter that encrypts first and moves large payloads second, so object storage only ever receives ciphertext.
- **TP-16** If `namespace` is not 1 to 128 characters of `A-Z a-z 0-9 . _ -`, `createDataConverter` throws before any I/O.
- **TP-23** Every Temporal Client and Worker of the system is built with this converter. (inspection)
- **TP-17** A history recorded through the converter replays through any converter with a ring holding its key and with the same storage.
- **TP-33** If the key or a referenced object of a recorded history is gone, its replay fails instead of proceeding.

### Public surface

- **TP-24** `@offscreen/temporal-payloads`, its only export entry, exports at runtime `KeyRing`, `createDataConverter`, `failureConverterPath` and `readKeyRing`, and nothing else.

## Services

None: the package only plugs into Temporal's client and worker, with no operation of its own to orchestrate.

## Files

Paths are relative to `src/`.

| Folder | Holds                                         | May import from |
| ------ | --------------------------------------------- | --------------- |
| `./`   | The one data converter and what it is made of | none            |

| File                         | Its job                                                                                                                                 | Must not hold                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `index.ts`                   | The package's public names (TP-24)                                                                                                      | Behavior: the files beside it                                                       |
| `data-converter.module.ts`   | `createDataConverter` in codec order, and `failureConverterPath` (TP-15)                                                                | Any encoding: the codecs                                                            |
| `failure-converter.entry.ts` | The failure converter Temporal loads by path into the Worker and the workflow sandbox (TP-8, TP-9)                                      | Any Node import, which the sandbox refuses                                          |
| `encryption.codec.ts`        | `EncryptionCodec`: encrypt and decrypt under the key ring (TP-4 to TP-7, TP-18, TP-26 to TP-28)                                         | Object storage: `claim-check.codec.ts`                                              |
| `claim-check.codec.ts`       | `ClaimCheckCodec`: move a large payload to object storage and read it back (TP-10 to TP-14, TP-16, TP-19, TP-29 to TP-32, TP-35, TP-36) | Encrypting: `encryption.codec.ts`; checking a reference: `claim-reference.rules.ts` |
| `claim-reference.rules.ts`   | Whether stored reference bytes are a valid claim (TP-31)                                                                                | Reading the object: `claim-check.codec.ts`                                          |
| `key-ring.rules.ts`          | `KeyRing` and `readKeyRing`: which keys are acceptable and which one an id names (TP-1 to TP-3, TP-25)                                  | The shape of the variable: `key-ring.schema.ts`                                     |
| `key-ring.schema.ts`         | The format of `PAYLOAD_CODEC_KEYS` and `PayloadKey`                                                                                     | Checking ids, lengths and duplicates: `key-ring.rules.ts`                           |
| `payload.mapper.ts`          | A payload to and from its protobuf bytes and metadata text                                                                              | Labels: `payload.types.ts`                                                          |
| `payload.types.ts`           | The metadata key, the claim threshold and the claim check's options                                                                     | Behavior: the codecs                                                                |
| `payload.errors.ts`          | `PayloadDecodeError` and `PayloadTooLargeError` (TP-6, TP-14)                                                                           | When to throw them: the codecs and rules                                            |

## Owned data

Constrained by [durable execution compatibility](../../../docs/system/compatibility-and-delivery.md#durable-execution).
The formats are the labels in [`src/payload.types.ts`](src/payload.types.ts), the layout in [`src/encryption.codec.ts`](src/encryption.codec.ts) and the reference in [`src/claim-check.codec.ts`](src/claim-check.codec.ts).

| Data                                  | Kept until                               | Erased by                                                        | Statements          |
| ------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------- | ------------------- |
| Objects under `temporal/<namespace>/` | The bucket's lifecycle rule expires them | The [object storage platform](#not-required), never this package | TP-19, TP-35, TP-36 |

- **TP-19** Stored objects live under `temporal/<namespace>/<sha256 of the stored bytes>`.
- **TP-35** An object's key holds no content, identifier or key id ([no private data in keys](../../../docs/system/privacy-and-data-lifecycle.md#invariants)).
- **TP-36** The package writes a stored object once and never changes or deletes it. (inspection)
- **TP-18** A payload written in the documented format decodes: the encryption label, key id label and layout (nonce, ciphertext, tag), and the reference label and shape.
- **TP-34** A persisted format, which is each of those TP-18 names, is never changed in place: a new format gets a new label, and the old one stays decodable for as long as a history or object holds it. (inspection)

## Invariants

- **TP-20** The package never logs, and none of its errors carries payload content or key material. (inspection)
- **TP-21** The package reads no ambient environment (`readKeyRing` reads only the `env` it is given), provisions no key, bucket or lifecycle rule, and holds no state shared between converters. (inspection)

## Bounds

- **TP-22** **Limit:** an inline payload in history is at most the claim threshold; a stored object is at most the object storage ceiling; decoding a reference reads at most the referenced size.

| Policy value                                                                       | Value         | Serves |
| ---------------------------------------------------------------------------------- | ------------- | ------ |
| `CLAIM_THRESHOLD_BYTES`                                                            | 131,072 bytes | TP-22  |
| `maximumObjectBytes` of [object storage](../object-storage/REQUIREMENTS.md#bounds) | OBJ-30        | TP-22  |

## Best effort

None: every payload is encoded and stored, or the call fails.

## Concerns

| Concern                   | Answer                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------- |
| Authorization             | None: the package has no actor; who may write to Temporal is bounded by its credentials.     |
| Untrusted input           | TP-2, TP-3, TP-6, TP-14, TP-31                                                               |
| Secrets and personal data | TP-2, TP-20, TP-25, TP-27, TP-28, TP-35                                                      |
| Concurrent calls          | TP-21, TP-30                                                                                 |
| Repetition and retry      | TP-30                                                                                        |
| A dependency fails        | TP-12, TP-13                                                                                 |
| Atomicity                 | TP-32                                                                                        |
| Retention and erasure     | TP-36                                                                                        |
| Telemetry                 | TP-20                                                                                        |
| Paid or external calls    | None: the only calls go to the object storage it is given, and a repeated write is harmless. |

## Not required

- Decoding payloads in Temporal's UI or CLI (a codec server): operators see ciphertext, and a release has no raw diagnostic access to stories ([development and release separation](../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Protecting what Temporal never passes through codecs: workflow and activity ids, types, task queue names and search attributes. Consumers keep content out of them.
- Refusing unencrypted payloads: who may write to Temporal is the boundary of its access credentials ([security boundaries](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- Generating, storing and rotating keys: the composition roots and the environment that supplies `PAYLOAD_CODEC_KEYS`.
- Expiring stored objects: a lifecycle rule on the `temporal/` prefix, owned by the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md), longer than the namespace's history retention plus the longest open execution ([erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)).
- Compression, per-story keys and payload conversion other than the SDK's default.

## Open questions

- **Needs clarification:** does TP-14's "before anything is written" cover the other payloads of the same call? The claim check stores them in order, so a large payload ahead of an oversized one is already stored when the call fails. Decides: the owner. Waits: TP-14.
