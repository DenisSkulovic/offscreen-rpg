# Content packages

`@offscreen/content-packages` turns the reviewed starter release (prompt templates) into validated, deterministic, stable values. It stores nothing and decides nothing about stories. The [requirements](#requirements) below are its contract; the authoring formats are in the [authoring guide](../../../docs/guides/content-package-authoring.md).

## Requirements

The requirement set of this package, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets); statement ID prefix `CPK`. Product intent stays with its product owners ([first contact](../../../docs/product/experience/first-contact.md), [Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)).

`(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the current behavior stays until its owner settles it. **Policy** marks a selected value that stays until it is changed with evidence through its owner.

### Purpose

Prepare and validate the starter release deterministically, so that downstream owners can show it and verify it. The consumer is the API, which reads the release once at boot and serves the catalogue.

### Required behavior

**Starter release.**

- `readStarterRelease(dir)` reads a starter tree once and returns the release, or refuses the whole tree. There is no partial release. It refuses an invalid descriptor or body, an item with no inventory entry (`release-unrecorded`), an item whose computed digest differs from its inventory entry (`release-mismatch`), a listed inventory entry with no validated item of the same `(kind, key, version)` (`release-incomplete`; a delisted entry needs no files), and any read the [source boundary](#invariants) refuses.
- The release lists only `listed` templates, each with `key`, `version`, `digest`, `title` and `summary`, and its optional suggested profile key.
- Each listed item has the identity `{key, version, digest}`. `getTemplate(key)` returns a listed template's text for display; a delisted or unknown key returns nothing. No operation resolves an identity to an item: no consumer selects a template by identity (maintainer note: prepared experiences and start-time template selection are retired).
- An item is withdrawn only by recording `listed: false`. It is then hidden from the listing and `getTemplate`. The inventory keeps the two delisted entries of the retired prepared experience (`experience` kind) so that the append-only history below holds; they need no files and nothing reads them, because no start selects a prepared experience any more.

**Templates.** A template is editable creative input for the participant's Story Prompt: key, version, title, summary, text and an optional suggested profile key. Its digest covers `[format, key, version, title, summary, bodyByteLength, bodySha256]`. The suggested profile key is a nonbinding hint outside the digest. The body is well-formed UTF-8, not blank and contains no NUL.

Texts are UTF-8 with LF line endings, not blank and contain no NUL. The digest covers every authored field and byte.

**Descriptor text and digest format.** Titles and summaries contain no NUL and no lone surrogate code unit. The v1 digests fix their field order.

The direction bound that template text becomes is defined by [Stories](../stories/REQUIREMENTS.md#required-behavior). This package reads it from Stories' browser-safe `@offscreen/stories/schemas` entry and does not define it. A statically invalid authored release is refused. A template only fills the Story Prompt field; the text the participant then submits is checked by Stories when the story is created.

**Inventory history.** Three obligations are distinct:

- **Maintainer obligation.** The inventory is append-only: a recorded `(kind, key, version)` keeps its digest forever, and changed content gets a new version and a new entry.
- **Historical verification.** Checking that a release keeps every earlier recorded entry and digest needs the earlier reviewed inventory, so it is a repository verification obligation, not a runtime check and not automatic CI enforcement. `pnpm --filter @offscreen/content-packages verify:history <baseline>` performs it ([authoring guide](../../../docs/guides/content-package-authoring.md)); a Change that edits the starter release runs it against its reviewed baseline and again against the integration target if that moved.
- **Runtime validation.** The reader proves only that the current tree agrees with the current inventory. It cannot prove historical consistency.

**Public surface.**

- **CPK-1** `@offscreen/content-packages` exports at runtime exactly `StarterReleaseError` and `readStarterRelease`. Nothing else is exported.

### Invariants

- **Determinism.** The same source bytes give the same prepared values and digests, whatever the file-system enumeration order.
- **Integrity.** A digest covers every field it is documented to cover. A listed item's recorded digest equals the digest computed from its content.
- **Stable values.** Every value a release returns is the same for the life of the process. No consumer can change what the release or another consumer later observes, whether by mutating a returned value or otherwise.
- **No authority from content.** Template text, Markdown and descriptors never grant permission, mechanics, access, clock, spend or funding consent. A profile suggestion never selects or grants a profile. An identity shown to a client is never client-granted authority.
- **Fail closed.** Any invalid item refuses the whole release. Nothing is defaulted, repaired or skipped.
- **Source boundary.** Reads accept only regular files under the canonical root, with no symbolic link at any path component, no traversal, no backslash or empty component, and a byte bound checked against the bytes actually read. The caller supplies a **trusted, stable source directory**. This hardens ordinary reads of that tree; it is not an OS sandbox and does not guarantee containment if a hostile actor concurrently replaces ancestor directories.
- **No side effects.** No database, network, provider, cache, clock or persistence. A release is read once and then serves concurrent readers without coordination.

### Bounds

Reading a release consumes bounded memory and file reads; every limit refuses on excess. Lengths are UTF-16 units unless bytes are stated.

**Shared contractual limits** (owned elsewhere; this package must not exceed them):

| Value                          | Limit                                            | Owner                                                                      |
| ------------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------- |
| Template text | 24,000 units, the direction bound | [Stories](../stories/REQUIREMENTS.md#bounds), product requirement |
| Release versions               | 1 to 2,147,483,647                               | Inventory schema (signed 32-bit integer)               |

**Engineering policy** (adjustable here with evidence):

| Value                                                                   | Limit                                                           |
| ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| Descriptors (`releases.json`, `templates.json`) | 64 KiB each                                                     |
| Body file                                                               | 256 KiB                                                         |
| Templates per catalogue                                                 | 1–64                                                            |
| Titles, summaries, keys                                                 | title ≤ 160, summary ≤ 512; key `[a-z0-9-]{1,64}`               |

Every read is limited to its own bound. A read allocates its file's opened size plus one byte and refuses a file whose size changes while it is read. The current release has five templates; that count is a content choice, not a product limit.

### Not required

These belong to other owners:

- Durable document storage and editions: [Document Collections](../../platform/document-collections/README.md).
- Story creation, configuration, provenance columns and effective creative settings: [Stories](../stories/REQUIREMENTS.md).
- Resolving and checking a profile release: [Storyteller](../storyteller/README.md) (`resolveBuiltinRelease`).
- Catalogue HTTP reads and the `STARTER_CONTENT_DIR` setting: the API. Shipping `content/starter` in the image: the deployment owner.
- Actor authorization, funding and entitlement: Stories, Usage and Entitlements. This package has no actor.
- Editorial, IP and rights acceptance of authored content. A passing read is not legal clearance.
- Reusable worlds and optional rule packages remain intended product capabilities, owned by their product pages ([Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [mechanics](../../../docs/product/story/mechanics.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)). Their implementation is designed against the Library architecture.

Not required at all: a CMS, a database-backed catalogue, user-authored templates, a plugin system, a cache, hot reload, a publication path, instant global withdrawal (delisting takes effect when rollout finishes and is not an emergency legal withdrawal route), and a hostile-filesystem sandbox.

## Source layout

| Path                         | Responsibility                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `src/starter-release/`       | Inventory rule, the release reader and the inventory history comparison            |
| `src/starter-templates/`     | Template catalogue and digest                                                      |
| `src/shared/`                | Bounded source reads and the shared key, version, hash and descriptor-text schemas |
| `scripts/verify-history.mjs` | `verify:history`, the explicit inventory history check                             |

Runtime dependencies: `zod` and `@offscreen/stories`, through its browser-safe `./schemas` entry only.

## Public API and consumers

| Export                                                                                                   | Consumer                                                                                                            |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `readStarterRelease`, `StarterRelease`, `StarterPin`                                                     | API boot and templates catalogue                                                                                              |
| `TemplateSummary`, `PreparedTemplate` | The shape of `StarterRelease`                                                                                       |
| `StarterReleaseError`, `StarterReleaseErrorCode`                                                         | The refusal contract (`release-unrecorded`, `release-mismatch`, `release-incomplete`); the API fails its boot on it |

The release-owned data and summaries are deeply frozen once, before the release is exposed, and typed `readonly`. Package tests import internal modules from `dist` directly.

## Build and test

```bash
pnpm exec turbo run test --filter=@offscreen/content-packages
```

This builds the package and runs its tests, including a read of the real `content/starter` release. Turbo's test inputs do not include `content/`, so a content-only edit can return a cached result.
