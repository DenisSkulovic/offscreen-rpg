# Content packages

`@offscreen/content-packages` turns the reviewed starter release (prompt templates and prepared experiences) into validated, deterministic, stable values. It stores nothing and decides nothing about stories. The [requirements](#requirements) below are its contract; the authoring formats are in the [authoring guide](../../../docs/guides/content-package-authoring.md).

## Requirements

The requirement set of this package, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets); statement ID prefix `CPK`. Product intent stays with its product owners ([first contact](../../../docs/product/experience/first-contact.md), [Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)).

`(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the current behavior stays until its owner settles it. **Policy** marks a selected value that stays until it is changed with evidence through its owner.

### Purpose

Prepare and validate the starter release deterministically, so that downstream owners can show it, pin it and verify it. The consumers are the API, which reads the release once at boot and serves the catalogue, and Story Play, which resolves template and experience pins at quote and launch and re-verifies a prepared experience's bytes before publishing its opening.

### Required behavior

**Starter release.**

- `readStarterRelease(dir)` reads a starter tree once and returns the release, or refuses the whole tree. There is no partial release. It refuses an invalid descriptor or body, an item with no inventory entry (`release-unrecorded`), an item whose computed digest differs from its inventory entry (`release-mismatch`), a listed inventory entry with no validated item of the same `(kind, key, version)` (`release-incomplete`; a delisted entry needs no files), a missing or symbolically linked `experiences/` directory, an experience whose key differs from its directory name, and any read the [source boundary](#invariants) refuses.
- The release lists only `listed` templates and experiences, each with `key`, `version`, `digest`, `title` and `summary`; an experience also lists its `adjustments` (below); a template also carries its optional suggested profile key.
- An exact pin `{key, version, digest}` resolves to the listed item with that identity, or to `stale`. An unknown key, another version, another digest or a delisted item is `stale`. Resolution is never by "latest" and never by key alone. `getTemplate(key)` returns a listed template's text for display beside its pin.
- An item is withdrawn only by recording `listed: false`. Its pin then resolves `stale`; stories already created keep their own provenance and copies.

**Templates.** A template is editable creative input for the participant's Story Prompt: key, version, title, summary, text and an optional suggested profile key. Its digest covers `[format, key, version, title, summary, bodyByteLength, bodySha256]`. The suggested profile key is a nonbinding hint outside the digest. The body is well-formed UTF-8, not blank and contains no NUL.

**Prepared experiences.** A prepared experience is a complete authored composition that needs no world or rule package. It has `START.md`, ordered supporting documents under `documents/`, an opening passage with its offered intentions, a per-domain invention maximum and recommended invention, a preset name, locks, and the exact recommended Storyteller profile release `{key, sourceSequence, digest}`. Validation refuses a recommended invention above its maximum in any domain, an unknown preset, a named preset whose recommended invention differs from its expansion under the maximum (`custom` prescribes none), a duplicate lock and any lock other than `invention.<domain>`.

**CPK-2** (for [SP-13](../story-play/REQUIREMENTS.md#starting-a-story)) A prepared experience states the customization it exposes as `adjustments`: a unique list drawn from `writer-settings` (the writer-facing overrides) and `invention.<domain>` (a story-level invention level for that domain, up to the experience's maximum). An experience exposes nothing by default; the list is required and may be empty. Validation refuses a domain that is both locked and adjustable and any other entry. The release lists the adjustments in the experience's summary and the prepared value carries them, and the summary also carries the recommended invention, the invention maximum, the preset and the locks, so that a consumer can offer exactly those adjustments and Story Play can refuse customization outside them.

Texts are UTF-8 with LF line endings, not blank and contain no NUL. The digest covers every authored field and byte, and `narrativeStartDigest` is exported so that a consumer can re-verify what it holds.

**Descriptor text and digest format.** Titles, summaries, document titles and offered intentions contain no NUL and no lone surrogate code unit. The v1 digests fix their field order, including the invention domain order `characters, places, groups, worldElements, history`, so a reordering of Stories' constants cannot change an existing digest.

The invention domains, levels, presets and locks, and the direction bound that `START.md` and template text become, are defined by [Stories](../stories/REQUIREMENTS.md#required-behavior). This package reads them from Stories' browser-safe `@offscreen/stories/schemas` entry and does not define them. A statically invalid authored release is refused; a release that passes is not a guarantee that every launch is eligible, which Stories and Story Play decide at launch.

**Inventory history.** Three obligations are distinct:

- **Maintainer obligation.** The inventory is append-only: a recorded `(kind, key, version)` keeps its digest forever, and changed content gets a new version and a new entry.
- **Historical verification.** Checking that a release keeps every earlier recorded entry and digest needs the earlier reviewed inventory, so it is a repository verification obligation, not a runtime check and not automatic CI enforcement. `pnpm --filter @offscreen/content-packages verify:history <baseline>` performs it ([authoring guide](../../../docs/guides/content-package-authoring.md)); a Change that edits the starter release runs it against its reviewed baseline and again against the integration target if that moved.
- **Runtime validation.** The reader proves only that the current tree agrees with the current inventory. It cannot prove historical consistency.

**Public surface.**

- **CPK-1** `@offscreen/content-packages` exports at runtime exactly `StarterReleaseError`, `narrativeStartDigest` and `readStarterRelease`. Nothing else is exported.

### Invariants

- **Determinism.** The same source bytes give the same prepared values and digests, whatever the file-system enumeration order.
- **Integrity.** A digest covers every field it is documented to cover. A pin resolves only to content whose computed digest equals it.
- **Stable values.** Every value a release returns is the same for the life of the process. No consumer can change what the release or another consumer later observes, whether by mutating a returned value or otherwise.
- **No authority from content.** Template text, `START.md`, Markdown and descriptors never grant permission, mechanics, access, clock, spend or funding consent. A profile suggestion or recommendation never selects or grants a profile. A pin is an input to server verification, never client-granted authority.
- **Fail closed.** Any invalid item refuses the whole release. Nothing is defaulted, repaired or skipped.
- **Source boundary.** Reads accept only regular files under the canonical root, with no symbolic link at any path component, no traversal, no backslash or empty component, and a byte bound checked against the bytes actually read. The caller supplies a **trusted, stable source directory**. This hardens ordinary reads of that tree; it is not an OS sandbox and does not guarantee containment if a hostile actor concurrently replaces ancestor directories.
- **No side effects.** No database, network, provider, cache, clock or persistence. A release is read once and then serves concurrent readers without coordination.

### Bounds

Reading a release consumes bounded memory and file reads; every limit refuses on excess. Lengths are UTF-16 units unless bytes are stated.

**Shared contractual limits** (owned elsewhere; this package must not exceed them):

| Value                          | Limit                                            | Owner                                                                      |
| ------------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------- |
| Template text, `START.md` text | 24,000 units, the direction bound                | [Stories](../stories/REQUIREMENTS.md#bounds), product requirement          |
| Release versions               | 1 to 2,147,483,647                               | Stories persistence (signed 32-bit `template_version`, `prepared_version`) |
| Experience title               | within the story title bound (1–200 code points) | [Stories](../stories/REQUIREMENTS.md#bounds)                               |
| Locks                          | ≤ 16                                             | Stories policy                                                             |

**Engineering policy** (adjustable here with evidence):

| Value                                                                   | Limit                                                           |
| ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| Descriptors (`releases.json`, `templates.json`, each `experience.json`) | 64 KiB each                                                     |
| Body file                                                               | 256 KiB                                                         |
| Templates per catalogue                                                 | 1–64                                                            |
| Experience                                                              | 1–32 documents; 1–4 offered intentions (label ≤ 80, text ≤ 500) |
| Titles, summaries, keys                                                 | title ≤ 160, summary ≤ 512; key `[a-z0-9-]{1,64}`               |
| Whole release                                                           | 32 MiB read in total; at most 64 experience directories         |

Every read is charged its actual bytes and is never allowed past the smaller of its own limit and the release's remaining budget. A read allocates its file's opened size plus one byte and refuses a file whose size changes while it is read. Experience directories are enumerated as a stream and refused at the 65th. The current release is 72 KiB on disk with five templates and one experience; those counts are content choices, not product limits.

### Not required

These belong to other owners:

- Durable document storage and editions: [Document Collections](../../platform/document-collections/README.md). Publishing a prepared opening, mapping `selection_stale`, and re-verifying held bytes at quote and launch: [Story Play](../story-play/README.md).
- Story creation, configuration, provenance columns and effective creative settings: [Stories](../stories/REQUIREMENTS.md).
- Resolving and checking a profile release: [Storyteller](../storyteller/README.md) (`resolveBuiltinRelease`).
- Catalogue HTTP reads and the `STARTER_CONTENT_DIR` setting: the API. Shipping `content/starter` in the image: the deployment owner.
- Actor authorization, funding and entitlement: Stories, Usage and Entitlements. This package has no actor.
- Editorial, IP and rights acceptance of authored content. A passing read is not legal clearance.
- Reusable worlds, optional rule packages, authored starting situations and world invention ceilings remain intended product capabilities, owned by their product pages ([Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [mechanics](../../../docs/product/story/mechanics.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)). Their implementation is designed against the Library architecture.

Not required at all: a CMS, a database-backed catalogue, user-authored templates, a plugin system, a cache, hot reload, a publication path, instant global withdrawal (delisting takes effect when rollout finishes and is not an emergency legal withdrawal route), and a hostile-filesystem sandbox.

## Source layout

| Path                         | Responsibility                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `src/starter-release/`       | Inventory rule, the release reader and the inventory history comparison            |
| `src/starter-templates/`     | Template catalogue and digest                                                      |
| `src/narrative-start/`       | Prepared experience schema, validation and digest                                  |
| `src/shared/`                | Bounded source reads and the shared key, version, hash and descriptor-text schemas |
| `scripts/verify-history.mjs` | `verify:history`, the explicit inventory history check                             |

Runtime dependencies: `zod` and `@offscreen/stories`, through its browser-safe `./schemas` entry only.

## Public API and consumers

| Export                                                                                                   | Consumer                                                                                                            |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `readStarterRelease`, `StarterRelease`, `StarterPin`                                                     | API boot and catalogue; Story Play quote, launch and prepared publication                                           |
| `narrativeStartDigest`, `PreparedNarrativeStart`                                                         | Story Play re-verification (`publication/verify-prepared.ts`) and its test fixtures                                 |
| `PinResolution`, `TemplateSummary`, `ExperienceSummary`, `PreparedTemplate`, `PreparedNarrativeDocument` | The shape of `StarterRelease`                                                                                       |
| `StarterReleaseError`, `StarterReleaseErrorCode`                                                         | The refusal contract (`release-unrecorded`, `release-mismatch`, `release-incomplete`); the API fails its boot on it |

The release-owned data and summaries are deeply frozen once, before the release is exposed, and typed `readonly`. The `{ status, value }` wrapper a resolution returns is fresh on each call and not frozen; changing it cannot change the held release data. Package tests import internal modules from `dist` directly.

## Build and test

```bash
pnpm exec turbo run test --filter=@offscreen/content-packages
```

This builds the package and runs its tests, including a read of the real `content/starter` release. Turbo's test inputs do not include `content/`, so a content-only edit can return a cached result.
