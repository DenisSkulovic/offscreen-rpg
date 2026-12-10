# W6-03 | Task queue

- **Base:** T01–T03 from `implementation/wave-vi-first-playable` at current main; T04 after W6-02 T06; T05 after Wave V on main and W6-02 joined. Anchors verified on `main` `9ec1a05f4` (`content-packages`) and `26a3e2d2f` (Wave V); recheck at dispatch.
- **State:** T01–T05 done and joined (2026-12-07); results in the [receipt](VERIFICATION.md#receipt-2026-12-07).
- **Contract owners:** [SCP §4–§5](../../../../open/first-playable/starter-content/E2-CANDIDATE.md#4-templates-and-prepared-experiences-release-data) and [CHANGE](ISSUE.md).
- **DAG:** T01 → T02 → T03 → T04 → T05. T01–T03 share the `content-packages` `src/index.ts` and `dist/`; T04 consumes T03; T05 consumes all.
- **Paths below** are relative to `packages/domain/content-packages/` unless they start with `content/` or `packages/`.

## T01 | `narrative-start` kind | DONE

- **Depth:** PATCH.
- **Requires:** the commission.
- **May write:** `src/narrative-start/{schema,validate}.ts` (new), `src/index.ts`, `test/narrative-start.test.mjs` (new).
- **Read:** SCP §5 "Schema" and "Settings mapping"; CATALOGUE "Prepared experience draft" (invention table, three intentions); `src/start/schema.ts:1–70` (style; it stays unchanged); `src/shared/document-schema.ts` (`logicalDocumentPathSchema`).
- **Algorithm:**
  - **`experienceDescriptorSchema`** (strict), format `offscreen.narrative-start.v1`:
    - `key` `^[a-z0-9-]{1,64}$`; `version` (positive integer); `title` ≤ 160; `summary` ≤ 512;
    - `start: 'START.md'`;
    - `documents: [{path, title}]` (1..32, unique paths under `documents/`, `.md`);
    - `opening: {file: 'opening.md', offeredIntentions: [{label ≤ 80, text ≤ 500}] 1..4}`;
    - `inventionMaximum` and `recommendedInvention`: each a record over exactly the five domains, of `reference-only | compatible-additions | broad`;
    - `inventionPreset`;
    - `locks` (≤ 16 strings);
    - `recommendedProfile {key, sourceSequence, digest}`.

    Any rules, world, sheet, clock or mechanics key fails the strict parse, which is the fail-closed rule.
  - **`validateNarrativeStart(descriptor, files: Map<path, Uint8Array>)`:**
    - fatal UTF-8 decoding, no NUL, LF only; START.md, the opening and each document must be nonblank;
    - `recommendedInvention[d] ≤ inventionMaximum[d]`;
    - `locks` match `^invention\.(characters|places|groups|worldElements|history)$`.

    It returns `PreparedNarrativeStart`: `{key, version, title, summary, start, documents[{path, title, text, bytes, sha256}], opening{passage, offeredIntentions}, inventionMaximum, recommendedInvention, inventionPreset, locks, recommendedProfile, digest}`.
  - **`narrativeStartDigest`** = SHA-256 hex of `JSON.stringify` of the fixed ordered array:

    ```text
    ['offscreen-narrative-start-v1', key, version, title, summary,
     [startBytes, startSha], [[path, title, bytes, sha], …in descriptor order],
     [openingBytes, openingSha], [[label, text], …],
     domains.map(d => inventionMaximum[d]), domains.map(d => recommendedInvention[d]),
     inventionPreset, [...locks].sort(), [profileKey, sourceSequence, profileDigest]]
    ```

    Only strings, integers and arrays are used, so the output is deterministic.
  - Export the schemas, the validator, the digest, `INVENTION_DOMAINS`, `INVENTION_LEVELS` and the types.
- **Test:** `pnpm --filter @offscreen/content-packages test`:
  - a minimal valid package;
  - the digest changes when any single byte, label or ceiling changes.
- **Negative:** each refused:
  - a `rules` key;
  - a fifth intention;
  - zero intentions;
  - a CRLF opening;
  - a NUL;
  - recommendation above maximum;
  - lock `pace`.
- **Stop:** the strict v1 start schema would have to change.

## T02 | Template catalogue | DONE

- **Depth:** PATCH.
- **Requires:** T01.
- **May write:** `src/starter-templates/{schema,validate}.ts` (new), `src/index.ts`, `test/starter-templates.test.mjs` (new).
- **Read:** SCP §4 "Identity" and "Template behavior"; CATALOGUE "Prompt templates".
- **Algorithm:**
  - `templateCatalogueSchema` (strict), format `offscreen.starter-templates.v1`. Each entry in `templates: [{key, version, title, summary, file: '<key>.md', suggestedProfileKey?}]` has a unique key.
  - `validateTemplates(catalogue, files)`: fatal UTF-8; the text is ≤ 24,000 UTF-16 units, well formed, without NUL, and nonblank. The template digest = SHA-256 of `JSON.stringify(['offscreen.starter-templates.v1', key, version, title, summary, bodyByteLength, bodySha256])`.
  - It returns `PreparedTemplate {key, version, digest, title, summary, text, suggestedProfileKey}`.
- **Test:** five synthetic templates; the digest matches a hand-computed vector.
- **Negative:** each refused:
  - 24,001 units;
  - a lone surrogate;
  - a duplicate key;
  - a missing file.
- **Stop.**

## T03 | Release reader and inventory | DONE

- **Depth:** PATCH: release integrity.
- **Requires:** T02.
- **May write:** `src/starter-release/{inventory,read}.ts` (new), `src/index.ts`, `test/starter-release.test.mjs` (new), `test/fixtures/starter/**` (new).
- **Read:** `src/shared/source-files.ts:52–136` (`readSourceFile(root, logicalPath, maximumBytes)`: no symlinks, stays within root); `src/start/import.ts:56–80` (descriptor read pattern); SCP §4 "Identity", "Verification" and "Retirement is delisting".
- **Algorithm:**
  - `releases.json` (strict), format `offscreen.starter-releases.v1`: `entries: [{kind: 'template' | 'experience', key, version, digest, listed: boolean}]`. A `(kind, key, version)` appears once. The file is append-only by review; history is in Git.
  - `readStarterRelease(rootDir)`:
    1. Read `releases.json`, `templates/templates.json` and every `experiences/<key>/experience.json` with `readSourceFile` and fixed byte bounds (64 KiB per descriptor, 256 KiB per body).
    2. Validate with T01 and T02.
    3. Require every current item to have an inventory entry with the same `(kind, key, version)` and digest. A different digest is `release-mismatch`; a missing entry is `release-unrecorded`.
    4. Return a frozen `StarterRelease`:
       - `listTemplates()` (listed only, without text);
       - `getTemplate(key)`;
       - `resolveTemplate(pin)`;
       - `resolveExperience(pin)`;
       - `listExperiences()`.

    A pin resolves only to a current, listed item with an equal version and digest. Anything else is `{status: 'stale'}`. The release is read once; nothing re-reads the directory.
- **Test:** a fixture tree with one template and one experience.
- **Negative:**
  - one edited byte with an unchanged inventory is refused at read;
  - a delisted entry's pin returns `stale`;
  - an older digest's pin returns `stale`;
  - a symlinked body is refused.
- **Stop.**

## T04 | Starter release data | DONE

- **Depth:** PATCH.
- **Requires:** T03, and W6-02 T06 (`storyteller-publish check content/storyteller` prints the `novelist` sequence-1 digest).
- **May write:** `content/starter/**`, `test/starter-content.test.mjs` (new).
- **Read:** CATALOGUE "Prompt templates", "Prepared experience draft" (START.md, three documents, opening, intentions, invention table); SCP §5 discriminator table.
- **Algorithm:**
  - Copy each fence byte-exact (LF, trailing newline): five `templates/<key>.md`, and the Bell's `START.md`, `documents/{larkwater,the-bell-custom,caretaker}.md` and `opening.md`.
  - Write `templates.json` (titles and summaries from the CATALOGUE headings and "Summary" lines; `suggestedProfileKey` from "Suggested sensibility") and `experience.json`:
    - key `bell-beneath-the-tide`, version 1;
    - the CATALOGUE invention table;
    - `inventionPreset: 'custom'`, `locks: []`;
    - `recommendedProfile {key: 'novelist', sourceSequence: 1, digest}` from the W6-02 check output.
  - Write `releases.json` with one listed entry per item, using the digests the reader computes.
- **Test:** `readStarterRelease('content/starter')` succeeds. The Bell component byte lengths and SHA-256 values equal the SCP §5 table: 1346/`d8b176b7…`, 514/`e92b5a12…`, 624/`8809e2ed…`, 535/`519cd9d7…`, 788/`521e871a…`.
- **Negative:** none beyond T03.
- **Stop:** a discriminator mismatch. Return to the design owner; never edit the bytes to fit, and never recompute the table here.

## T05 | Production `publishPreparedOpening` | DONE

- **Depth:** high: authored publication without an attempt.
- **Requires:**
  - T04;
  - Wave V on main (WVW-07/08 joined);
  - W6-01 T01 and W6-02 joined;
  - the custodian has added `@offscreen/content-packages` to the `story-play` manifest and the lockfile.
- **May write:** `packages/domain/story-play/src/prepared/verify.ts` (new), `packages/domain/story-play/src/publication/prepared-opening.ts` (the export, and renaming WVW-08's private body to `commitPreparedOpening` so the exported `publishPreparedOpening` can own the name; no change to the body), `packages/domain/story-play/src/index.ts`, `packages/domain/story-play/test/**` (new cases only).
- **Read:** the WVW-08 [CHANGE](../2026-12-06--wvw-08-writer-publication/ISSUE.md) item 3 "Two predicates" and the joined `prepared-opening.ts`; CONVERGENCE §3.1–3.2; SCP §5 "Publication".
- **Algorithm:**
  - **`verifyPreparedRelease(release: StarterRelease, pin)`:**
    - `resolveExperience(pin)`, where `stale` returns `{status: 'selection-stale'}`;
    - recompute `narrativeStartDigest` from the held bytes and require equality, where a difference is an integrity error, thrown;
    - map to WVW-08's `release` value: `{key, version, digest, passage: opening.passage, offeredIntentions: [{label, intent}], documents: [{path, title, text}]}` (the field shape WVW-08 names; the experience `text` maps to `intent`), and `start` (START.md, which W6-06 T0 writes as the story's Stories `direction`).
  - **`publishPreparedOpening(tx, {storyId, admissionId, pin, release})`** is the exported production entry. It verifies, then calls WVW-08's private body (`commitPreparedOpening`) with the verified value. No caller can pass bytes, an `authored` flag or a pre-built release value.
  - Export `publishPreparedOpening` and `verifyPreparedRelease` from the `story-play` index.
- **Test:** `story-play` unit tests:
  - `INVENTION_DOMAINS` and `INVENTION_LEVELS` from `content-packages` equal the Stories ones;
  - `experience.json`'s `recommendedProfile.digest` equals `builtinReleaseDigest` of `content/storyteller/profiles/novelist/profile.json`.
- **Native (disposable PostgreSQL):** see [PROOF](VERIFICATION.md) G02.
- **Negative:** each publishes nothing:
  - an admission with an attempt;
  - an admission not at base 0;
  - a pin with a wrong digest;
  - a delisted pin.
- **Stop:**
  - WVW-08's joined `release` value has no field for offered intentions;
  - the joined body needs a caller-supplied `authored` flag.

  Return either one to the planner; do not change WVW-08's body here. The required WVW-08 correction (`release` carries `offeredIntentions: [{label, intent}]`, with a unit test that the non-null passage-intentions CHECK is met) is recorded as a Wave V packet dependency in the [group README](../../../../open/first-playable/implementation/EPIC.md#open-gaps-carried-to-readiness).
