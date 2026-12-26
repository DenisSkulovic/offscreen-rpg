# packages/foundation/temporal-payloads requirements

- **ID prefix:** `TP`
- **Kind:** server package
- **Owns:** the one Temporal data converter of every Client and Worker (payload encryption, encrypted failure text, large payloads moved to object storage), the key ring and its configuration, the persisted payload formats and the objects it stores.
- **Does not own:** keeping and replacing the keys ([secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials); who does it is an [open question](#for-the-tech-lead-to-find-out)), the bucket and its lifecycle ([object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md)), workflow and activity code ([Worker](../../../apps/worker/REQUIREMENTS.md)).

## Purpose

Temporal Payloads keeps story content out of Temporal: what a Client or Worker hands to Temporal as input, result or failure is encrypted before it leaves the process, and a payload too large for workflow history goes to object storage ([no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [durable execution never holds secrets](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
Consumers: the API's Temporal Client, the Worker's Client and Worker, the release build of its workflow bundle, and the durable-execution tests of Story Play and the API.
Today the Workflows carry only identifiers, answers without story text, and the messages of errors. The conversation of a turn passes through here once [each step of a turn is a step of its Workflow](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/work/open/turn-steps/PROPOSAL.md).

## Promises

- **TP-P1** **No story can be read in Temporal, nor in what is stored for it.** What the work of a story hands to Temporal, messages of errors included, is encrypted before it leaves the process, and so is what is stored outside Temporal because it is large. No error of this package holds the text or a key. The names and numbers that Temporal needs in the open, and the headers that carry a trace, are not covered: whoever chooses them keeps stories out of them.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-174).
- **TP-P2** **Exactly what went in comes out, or nothing.** An encrypted text that was altered, is incomplete or is lost is noticed and refused. Work never goes on with a damaged or an empty text in its place. Two things are not noticed yet: a whole encrypted text put in the place of another one under the same key, and a text that was never encrypted.
  For: [input is checked at every untrusted boundary](../../../docs/system/security-boundaries.md#trust-boundaries), [admitted work resumes from committed state](../../../docs/system/durability-and-recovery.md#required-behavior), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-49).
- **TP-P3** **A long text does not stop a story.** A text too large for Temporal's own record is stored beside it, up to a fixed size. One that is larger still is refused for good, and is not stored.
  For: [decision 0010](../../../docs/decisions/0010-s3-object-storage.md#decision-drivers), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).
- **TP-P4** **A short outage is waited out.** While the storage cannot be reached, the failure says that it may pass, so the work is tried again and can go on, within the tries and the time that it has. Work whose text can never be read again does not go on: it ends when those are used up, and is counted.
  For: [admitted work survives, retries are bounded](../../../docs/system/durability-and-recovery.md#required-behavior), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-13).
- **TP-P5** **A new key or a new version does not cut off old work.** What was written before stays readable, for as long as its key is kept and what was stored for it is still there.
  For: [durable execution compatibility](../../../docs/system/compatibility-and-delivery.md#durable-execution), [old and new versions run side by side](../../../docs/system/compatibility-and-delivery.md#rollout).
- **TP-P6** **What is stored lies in one place, so that it can expire.** Everything that one environment stores here lies under one address, which a single expiry rule of the storage can cover, so that it is gone within 7 days together with the histories. That rule is not built: today what is stored stays, encrypted, for good.
  For: [encrypted copies expire](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [the object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md) (OS-8).
- **TP-P7** **One form for every process.** What the API hands over, the Worker can read, because both are given the same converter with the same keys. It works only with the settings that it is given, and a wrong one is refused at the start and not in the middle of a story.
  For: [the API](../../../apps/api/REQUIREMENTS.md), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-49), [Story Play](../../domain/story-play/REQUIREMENTS.md).

## Interface

### Offers

| Name                   | Kind     | Statements          |
| ---------------------- | -------- | ------------------- |
| `createDataConverter`  | function | TP-15, TP-16, TP-24 |
| `failureConverterPath` | constant | TP-9, TP-24         |
| `KeyRing`              | class    | TP-3, TP-24, TP-28  |
| `readKeyRing`          | function | TP-1, TP-2, TP-24   |

### Errors

| Error                                                                           | Means                                                          | What changed                              | Statements         |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------- | ------------------ |
| `Error` `Invalid payload key configuration: PAYLOAD_CODEC_KEYS`                 | The variable holds no valid key ring                           | Nothing                                   | TP-2               |
| `Error` from `new KeyRing`                                                      | A key id, a key length or a repeated id is wrong               | Nothing                                   | TP-3, TP-28        |
| `Error` from `createDataConverter`                                              | The namespace is not allowed                                   | Nothing                                   | TP-16              |
| `PayloadDecodeError`, a non-retryable `ApplicationFailure`                      | A payload or its stored object cannot be decrypted or verified | Nothing                                   | TP-6, TP-12, TP-31 |
| `PayloadTooLargeError`, a non-retryable `ApplicationFailure`                    | An encrypted payload exceeds the object storage ceiling        | Objects stored earlier in the call remain | TP-14              |
| The `ObjectStorageError` of [object storage](../object-storage/REQUIREMENTS.md) | Storage failed in a way that may pass                          | Objects stored earlier in the call remain | TP-13              |

### Configuration

| Setting                | Required | Checked by                | Statements  |
| ---------------------- | -------- | ------------------------- | ----------- |
| `PAYLOAD_CODEC_KEYS`   | Yes      | `readKeyRing`             | TP-1, TP-2  |
| `keyRing`              | Yes      | the `KeyRing` constructor | TP-3, TP-28 |
| `claimCheck.storage`   | Yes      | the compiler              | TP-15       |
| `claimCheck.namespace` | Yes      | `createDataConverter`     | TP-16       |

## Required behavior

### Configuration

The format of the variable is in [`src/key-ring.schema.ts`](src/key-ring.schema.ts).

- **TP-1** `readKeyRing(env)` returns the key ring in `PAYLOAD_CODEC_KEYS`: a current key and any previous keys, each an id and 32 key bytes. (for TP-P7)
- **TP-2** If `PAYLOAD_CODEC_KEYS` is missing or does not hold a valid key ring, `readKeyRing` throws an error that names the variable and contains none of its value. (for TP-P1, TP-P7)
- **TP-3** `new KeyRing(ring)` refuses a key id that is not 1 to 64 characters of `A-Z a-z 0-9 . _ -`, a key that is not 32 bytes and two keys with the same id.
  Without it, a payload's key id could name two keys. (for TP-P5, TP-P7)

### Encryption

- **TP-4** Every payload the converter encodes, its own metadata included, is encrypted with AES-256-GCM under the ring's current key, with a fresh random 96-bit nonce.
  Without the nonce, somebody who sees only Temporal could learn that two texts are the same. (for TP-P1)
- **TP-26** An encrypted payload is labelled with its key's id, which is authenticated with the ciphertext.
  Without it, nobody could tell which key opens a payload after the current one was replaced. (for TP-P2, TP-P5)
- **TP-5** Decoding a payload encrypted under any key in the ring returns exactly the original payload, so a ring that keeps the previous keys decodes everything written before a rotation. (for TP-P2, TP-P5)
- **TP-6** If the payload's key id is not in the ring, or its bytes or key id were altered, decoding fails with the non-retryable `PayloadDecodeError`. (for TP-P2)
- **TP-28** No error of the package contains payload content or key material.
  Without it, a refused key ring or an altered payload would show its secret where errors are read. (for TP-P1)
- **TP-7** A payload not labelled as encrypted passes decoding unchanged. (no reason found)

### Failures

- **TP-8** Failure messages and stack traces are encoded with the payloads, so they reach Temporal encrypted and decode back exactly.
  Without it, an error that quotes a text, as those of a database can, would show it to whoever reads Temporal. (for TP-P1)
- **TP-9** The module at `failureConverterPath` loads inside the workflow sandbox, so a Worker bundles workflows with it.
  Without it, Workflows could not run with this converter, or the errors that they throw would reach Temporal readable. (for TP-P1, TP-P7)

### Large payloads

Constrained by [size-bounded input](../../../docs/system/performance-and-capacity.md#required-behavior).

- **TP-10** Only an encrypted payload larger than the claim threshold of 32 KiB is written to object storage; any other stays inline.
  Without the difference, every small step would wait for object storage, or a large one would not fit into the history. (for TP-P3)
- **TP-37** In place of a stored payload, the history holds a reference with its digest and size, and nothing else.
  Without it, a history could still grow with the text, or show something of it. (for TP-P1, TP-P3)
- **TP-30** An object that already exists under the same key is accepted. (no reason found)
- **TP-11** Decoding a reference reads its object with the referenced size as the read limit and returns the original payload. (for TP-P2)
- **TP-31** If the object's size or digest differs from the reference, or the reference is malformed, decoding fails with `PayloadDecodeError`. (for TP-P2)
- **TP-12** If the referenced object is missing, decoding fails with `PayloadDecodeError`. (for TP-P2)
- **TP-13** If object storage is `unavailable`, encoding or decoding fails with that storage error, which is retryable: the task retries. (for TP-P4)
- **TP-32** No reference is emitted before its object is written.
  Without it, a history could name an object that was never stored, and its work could not go on. (for TP-P2)
- **TP-14** If an encrypted payload exceeds the object storage ceiling, encoding fails with the non-retryable `PayloadTooLargeError`, and that payload is not written.
  Other payloads of the same call may be stored already. (for TP-P3)

### Assembly

The options are the parameter type of `createDataConverter` in [`src/data-converter.module.ts`](src/data-converter.module.ts).

- **TP-15** `createDataConverter({ keyRing, claimCheck: { storage, namespace } })` returns a data converter that encrypts first and moves large payloads second, so object storage only ever receives ciphertext. (for TP-P1)
- **TP-16** If `namespace` is not 1 to 128 characters of `A-Z a-z 0-9 . _ -`, or is `.` or `..` `(not built)`, `createDataConverter` throws before any I/O. (for TP-P7)
- **TP-23** Every Temporal Client and Worker of the system is built with this converter. (inspection)
  Without it, one process could hand over a readable text, or one that another cannot read. (for TP-P1, TP-P7)
- **TP-17** A history recorded through the converter replays through any converter with a ring holding its key and with the same storage. (for TP-P5)

### Public surface

- **TP-24** `@offscreen/temporal-payloads`, its only export entry, exports at runtime `KeyRing`, `createDataConverter`, `failureConverterPath` and `readKeyRing`, and nothing else.
  Without it, a consumer could build a converter that stores large payloads and does not encrypt them. (for TP-P1, TP-P7)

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
| `encryption.codec.ts`        | `EncryptionCodec`: encrypt and decrypt under the key ring (TP-4 to TP-7, TP-18, TP-26, TP-28)                                           | Object storage: `claim-check.codec.ts`                                              |
| `claim-check.codec.ts`       | `ClaimCheckCodec`: move a large payload to object storage and read it back (TP-10 to TP-14, TP-16, TP-19, TP-30 to TP-32, TP-36, TP-37) | Encrypting: `encryption.codec.ts`; checking a reference: `claim-reference.rules.ts` |
| `claim-reference.rules.ts`   | Whether stored reference bytes are a valid claim (TP-31)                                                                                | Reading the object: `claim-check.codec.ts`                                          |
| `key-ring.rules.ts`          | `KeyRing` and `readKeyRing`: which keys are acceptable and which one an id names (TP-1 to TP-3, TP-28)                                  | The shape of the variable: `key-ring.schema.ts`                                     |
| `key-ring.schema.ts`         | The format of `PAYLOAD_CODEC_KEYS` and `PayloadKey`                                                                                     | Checking ids, lengths and duplicates: `key-ring.rules.ts`                           |
| `payload.mapper.ts`          | A payload to and from its protobuf bytes and metadata text                                                                              | Labels: `payload.types.ts`                                                          |
| `payload.types.ts`           | The metadata key, the claim threshold and the claim check's options                                                                     | Behavior: the codecs                                                                |
| `payload.errors.ts`          | `PayloadDecodeError` and `PayloadTooLargeError` (TP-6, TP-14)                                                                           | When to throw them: the codecs and rules                                            |

## Owned data

Constrained by [durable execution compatibility](../../../docs/system/compatibility-and-delivery.md#durable-execution).
The formats are the labels in [`src/payload.types.ts`](src/payload.types.ts), the layout in [`src/encryption.codec.ts`](src/encryption.codec.ts) and the reference in [`src/claim-check.codec.ts`](src/claim-check.codec.ts).

| Data                                  | Kept until                                                                              | Erased by                                                        | Statements   |
| ------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------ |
| Objects under `temporal/<namespace>/` | A lifecycle rule of the bucket expires them; today for good ([defect](#defects-to-fix)) | The [object storage platform](#not-required), never this package | TP-19, TP-36 |

- **TP-19** The key of a stored object is exactly `temporal/<namespace>/<sha256 of the stored bytes>`.
  Without it, a key could tell something of a story ([no private data in keys](../../../docs/system/privacy-and-data-lifecycle.md#invariants)), or an expiry rule miss an object. (for TP-P1, TP-P6)
- **TP-36** The package writes a stored object once and never changes or deletes it. (inspection)
  Without it, a history that is still needed could lose what it refers to. (for TP-P5)
- **TP-18** A payload written in the documented format decodes: the encryption label, key id label and layout (nonce, ciphertext, tag), and the reference label and shape. (for TP-P5)
- **TP-34** A persisted format, which is each of those TP-18 names, is never changed in place: a new format gets a new label, and the old one stays decodable for as long as a history or object holds it. (inspection) (for TP-P5)

## Invariants

- **TP-20** The package never logs. (inspection)
  Without it, what it handles could stand in a log that no rule of the host has checked. (for TP-P1)
- **TP-21** The package reads no ambient environment (`readKeyRing` reads only the `env` it is given), provisions no key, bucket or lifecycle rule, and holds no state shared between converters. (inspection)
  Without it, two converters in one process could use each other's keys, or a setting that nobody checked. (for TP-P7)

## Bounds

The limits are stated where they act: what stays inline (TP-10), what is stored at most (TP-14) and what a decoding reads at most (TP-11).
The claim threshold follows from the longest turn of a story, which hands Temporal about 250 payloads: at 32 KiB each they come to about 8 MB, whatever they hold, and its history stays below 10 MB ([SP-265](../../domain/story-play/REQUIREMENTS.md#bounds)).

| Policy value                                                                       | Value        | Serves       |
| ---------------------------------------------------------------------------------- | ------------ | ------------ |
| `CLAIM_THRESHOLD_BYTES`                                                            | 32,768 bytes | TP-10        |
| `maximumObjectBytes` of [object storage](../object-storage/REQUIREMENTS.md#bounds) | OBJ-30       | TP-11, TP-14 |

## Best effort

None: every payload is encoded and stored, or the call fails.

## Concerns

| Concern                   | Answer                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the package has no actor; who may write to Temporal is bounded by its credentials.                         |
| Untrusted input           | TP-2, TP-3, TP-6, TP-14, TP-16, TP-31; what is not noticed is an [open question](#for-the-tech-lead-to-find-out) |
| Secrets and personal data | TP-2, TP-4, TP-8, TP-15, TP-19, TP-20, TP-28, TP-37                                                              |
| Concurrent calls          | TP-21; every encoding makes an object of its own (TP-4)                                                          |
| Repetition and retry      | TP-4: a repeated encoding stores a new object, and the old one stays until it expires                            |
| A dependency fails        | TP-12, TP-13                                                                                                     |
| Atomicity                 | TP-32                                                                                                            |
| Retention and erasure     | TP-19, TP-36; nothing expires yet ([defect](#defects-to-fix))                                                    |
| Telemetry                 | TP-20                                                                                                            |
| Paid or external calls    | None: the only calls go to the object storage it is given, and a repeated write is harmless.                     |

## Not required

- Decoding payloads in Temporal's UI or CLI (a codec server): operators see ciphertext, and a release has no raw diagnostic access to stories ([development and release separation](../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Protecting what Temporal never passes through codecs: workflow and activity ids, types, task queue names, search attributes and headers, in which the API sends the identity of a trace. Consumers keep content out of them.
- Generating, keeping and replacing keys: the environment that supplies `PAYLOAD_CODEC_KEYS`. Nobody states how yet ([open question](#for-the-tech-lead-to-find-out)).
- Expiring stored objects: a lifecycle rule on the `temporal/` prefix, owned by the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md), longer than the namespace's history retention plus the longest open execution, and short enough that both are gone within 7 days ([design](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/work/open/turn-steps/PROPOSAL.md), [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)).
- Compression, per-story keys and payload conversion other than the SDK's default.

## Open questions

### Defects to fix

- **Defect:** nothing that is stored here ever goes. [Encrypted copies are to expire](../../../docs/system/privacy-and-data-lifecycle.md#erasure) within their bound, but neither the rule that lets them ([OS-8](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior)) nor the declared lifetime of the histories ([TMP-3](../../../infra/kubernetes/platform/temporal/REQUIREMENTS.md#required-behavior)) is built. [Decision 0008](../../../docs/decisions/0008-temporal-durable-execution.md#consequences) and the [concept page](../../../docs/architecture/concepts/durable-execution.md) say that erasing a story deletes its histories, and no code does. Every new try of a step stores its text anew, so copies stay that no history names. Nobody is affected while the Workflows carry no story text. Target, decided by the owner: histories and what is stored for them are gone within 7 days together. The [design of the turn's steps](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/work/open/turn-steps/PROPOSAL.md) brings it, keeps story writing off in the release until then, and corrects the two pages. Decides: the tech lead, how. Waits: TP-P6, OS-8, TMP-3.
- **Defect:** the namespaces `.` and `..` are accepted, but object storage refuses the keys that they make, so the first large payload fails instead of the start. Its error, `invalid-key`, is also passed on as one that may pass, although it never will. Nobody uses such a name. Decides: the tech lead, how. Waits: TP-13, TP-16.

### Questions for the owner

No question was found.

### For the tech lead to find out

- **Needs clarification:** who replaces a key, how, and who notices that one is lost? No page or tool does it, and the [threat model](../../../docs/architecture/threat-model.md) already speaks of a rotating key. A new key has to reach every process as a previous one before any process writes with it, and an old one has to stay until the last history and stored text under it have expired. When a key is lost, every unfinished turn under it fails, while the stories themselves are not affected: they are kept in the database, without this key. The Worker counts the work that it cannot read (WRK-13), but not that a key is missing, and nobody is alerted. A key with random nonces is also [good for 2^32 payloads](https://csrc.nist.gov/pubs/sp/800/38/d/final) at most, counted over all processes that share it, which the [design load](../../../docs/system/performance-and-capacity.md#design-load) could reach. Recommended: a runbook that replaces the key in these steps at a fixed interval, a copy of the keys beside the other secrets of the release, and an alert on work that cannot be read. Decides: the tech lead. Waits: TP-P5, TP-5.
- **Needs clarification:** may a payload without the encryption label pass, as it does today (TP-7)? It hides a mistake: a Client built without this converter would write readable stories into Temporal, and the Worker would take them without a word. Whoever may write to Temporal could also hand it any text that way. Temporal's [own example](https://github.com/temporalio/samples-typescript/blob/main/encryption/src/encryption-codec.ts) lets them pass; nobody was found here who sends one, and headers do not come through here. Recommended: refuse them, unless the durable tests show a sender that needs it. Decides: the tech lead. Waits: TP-P1, TP-P2, TP-7.
- **Needs clarification:** is an encrypted payload to be bound to its place? Only the id of its key is sealed with it, so whoever may write to Temporal could put one whole payload in the place of another, even of another story, and it would be read. Temporal's own example binds nothing. Its SDK now tells a codec the Workflow that a payload belongs to, but calls that experimental. Recommended: leave it while only our own processes may write to Temporal, and bind it to the Workflow, as a new format (TP-34), once that part of the SDK is stable. Decides: the tech lead. Waits: TP-P2, TP-26.
- **Needs clarification:** is it enough that unreadable work ends late? The errors of TP-6, TP-12 and TP-31 say that trying again is useless, but Temporal does so all the same: its SDK marks an unreadable input of an Activity as one that may pass, and repeats a Workflow's task until its time is up. The same holds for a Workflow that hands over a text that is too large (TP-14). A person waits that long for a passage that cannot come. Recommended: accept it, because both are bounded and it takes a lost key or object, and let the alert on unreadable work above tell an operator. Decides: the tech lead. Waits: TP-P4, TP-14.
- **Needs clarification:** who needs it that an object that already exists is accepted? Every encryption gives other bytes, and a write is tried once, so a repeated one never meets its own key again. Recommended: drop the statement. Decides: the tech lead. Waits: TP-30.
