# Content Packages requirements

The requirement set of this package, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets); statement ID prefix `CPK`. Product intent stays with its product owners ([first contact](../../../docs/product/experience/first-contact.md), [Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)).

`(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the current behavior stays until its owner settles it. **Policy** marks a selected value that stays until it is changed with evidence through its owner.

## Purpose

Prepare and validate the starter release deterministically, so that downstream owners can show it and verify it. The consumer is the API, which reads the release once at boot and serves the catalogue.

## Required behavior

**Starter release.**

- **CPK-2** `starterReleases.read(dir)`, of the services `createContentPackageServices()` creates, reads a starter tree once and returns the release, or refuses the whole tree. There is no partial release. It refuses an invalid descriptor or body, an item with no inventory entry (`release-unrecorded`), an item whose computed digest differs from its inventory entry (`release-mismatch`), a listed inventory entry with no validated item of the same `(kind, key, version)` (`release-incomplete`; a delisted entry needs no files), and any read the [source boundary](#invariants) refuses.
- **CPK-3** The release lists only `listed` templates, each with `key`, `version`, `digest`, `title` and `summary`.
- **CPK-4** Each listed item has the identity `{key, version, digest}`. `getTemplate(key)` returns a listed template's text for display; a delisted or unknown key returns nothing. No operation resolves an identity to an item: no consumer selects a template by identity (maintainer note: prepared experiences and start-time template selection are retired).
- **CPK-5** An item is withdrawn only by recording `listed: false`. It is then hidden from the listing and `getTemplate`. The inventory keeps the two delisted entries of the retired prepared experience (`experience` kind) so that the append-only history below holds; they need no files and nothing reads them, because no start selects a prepared experience any more.

**Templates.**

- **CPK-6** A template is editable creative input for the participant's Story Prompt: key, version, title, summary and text. Its digest covers `[format, key, version, title, summary, bodyByteLength, bodySha256]`. The body is well-formed UTF-8, not blank and contains no NUL.

- **CPK-7** Texts are UTF-8 with LF line endings, not blank and contain no NUL. The digest covers every authored field and byte.

**Descriptor text and digest format.**

- **CPK-8** Titles and summaries contain no NUL and no lone surrogate code unit. The v1 digests fix their field order.

- **CPK-9** The direction bound that template text becomes is defined by [Stories](../stories/REQUIREMENTS.md#required-behavior). This package reads it from Stories' browser-safe `@offscreen/stories/schemas` entry and does not define it. A statically invalid authored release is refused. A template only fills the Story Prompt field; the text the participant then submits is checked by Stories when the story is created.

**Inventory history.** Three obligations are distinct:

- **CPK-10** **Maintainer obligation.** The inventory is append-only: a recorded `(kind, key, version)` keeps its digest forever, and changed content gets a new version and a new entry.
- **CPK-11** **Historical verification.** Checking that a release keeps every earlier recorded entry and digest needs the earlier reviewed inventory, so it is a repository verification obligation, not a runtime check and not automatic CI enforcement. `pnpm --filter @offscreen/content-packages verify:history <baseline>` performs it ([authoring guide](../../../docs/guides/content-package-authoring.md)); a Change that edits the starter release runs it against its reviewed baseline and again against the integration target if that moved. (inspection)
- **CPK-12** **Runtime validation.** The reader proves only that the current tree agrees with the current inventory. It cannot prove historical consistency. (inspection)

**Public surface.**

- **CPK-1** `@offscreen/content-packages` exports at runtime exactly `StarterReleaseError` and `createContentPackageServices`. Nothing else is exported.

## Services

Content Packages is one service ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). A statement its row does not name holds for the package as a whole, as do the bounds.

| Service                 | Responsible for                                                 | Statements     | May call | Not its job      |
| ----------------------- | --------------------------------------------------------------- | -------------- | -------- | ---------------- |
| `StarterReleaseService` | Reading the starter content and accepting or refusing all of it | CPK-2 to CPK-9 | none     | Storing anything |

Whole package: CPK-1 and CPK-10 to CPK-19.

## Files

Content Packages is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder               | Holds                                                                     | May import from                                       |
| -------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| `./`                 | The public surface and the wiring                                         | every folder                                          |
| `source-files/`      | Bounded reads of a source directory                                       | none                                                  |
| `descriptors/`       | The field shapes every descriptor of a release shares                     | none                                                  |
| `starter-templates/` | The template catalogue and the digest of a template                       | `descriptors/`                                        |
| `starter-release/`   | A release as a whole: its inventory, what it offers and why it is refused | `descriptors/`, `starter-templates/`, `source-files/` |

| File                                             | Its job                                                                           | Must not hold                                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `index.ts`                                       | The package's public surface                                                      | Wiring, which is `content-packages.module.ts`                                            |
| `content-packages.module.ts`                     | Creates the starter release service and its file client                           | Reading steps, which are `starter-release/starter-release.service.ts`                    |
| `source-files/source-file.client.ts`             | Reads one regular file under a root, without following links, within a byte bound | What a release's files are called, which is `starter-release/starter-release.service.ts` |
| `source-files/source-path.rules.ts`              | Which logical paths are acceptable and within the root                            | File system calls, which are `source-files/source-file.client.ts`                        |
| `descriptors/descriptor.schema.ts`               | Key, version and digest shapes                                                    | Whole descriptor shapes, which are the inventory and catalogue schemas                   |
| `descriptors/descriptor.rules.ts`                | The bounded human text a descriptor may hold                                      | Shapes that take no bound, which are `descriptors/descriptor.schema.ts`                  |
| `starter-templates/template-catalogue.schema.ts` | The shape of `templates.json`                                                     | Body checks, which are `starter-templates/template.rules.ts`                             |
| `starter-templates/template.rules.ts`            | A template's body checks, its digest and its prepared value                       | Whether the inventory accepts it, which is `starter-release/inventory.rules.ts`          |
| `starter-release/starter-release.service.ts`     | `StarterReleaseService`: one read of a tree, all or nothing                       | Refusal decisions, which are `starter-release/inventory.rules.ts`                        |
| `starter-release/starter-release.state.ts`       | One read release, frozen, answering its listing and templates                     | Reading files, which is `starter-release/starter-release.service.ts`                     |
| `starter-release/starter-release.types.ts`       | The shapes a release hands its consumer                                           | The prepared template, which is `starter-templates/template.rules.ts`                    |
| `starter-release/starter-release.errors.ts`      | `StarterReleaseError` and its codes                                               | When each is thrown, which is `starter-release/inventory.rules.ts`                       |
| `starter-release/release-document.mapper.ts`     | Descriptor bytes to a JSON value                                                  | Shape validation, which is the schemas                                                   |
| `starter-release/inventory.schema.ts`            | The shape of `releases.json` and its unique identities                            | Matching items to entries, which is `starter-release/inventory.rules.ts`                 |
| `starter-release/inventory-identity.rules.ts`    | The one spelling of an item's `(kind, key, version)`                              | Digest comparison, which is `starter-release/inventory.rules.ts`                         |
| `starter-release/inventory.rules.ts`             | Which read items the inventory accepts and lists                                  | Comparing two inventories, which is `starter-release/history.rules.ts`                   |
| `starter-release/history.rules.ts`               | Whether an inventory keeps every earlier entry and digest                         | Running git, which is `scripts/verify-history.mjs`                                       |

## Invariants

- **CPK-13** **Determinism.** The same source bytes give the same prepared values and digests, whatever the file-system enumeration order.
- **CPK-14** **Integrity.** A digest covers every field it is documented to cover. A listed item's recorded digest equals the digest computed from its content.
- **CPK-15** **Stable values.** Every value a release returns is the same for the life of the process. No consumer can change what the release or another consumer later observes, whether by mutating a returned value or otherwise.
- **CPK-16** **No authority from content.** Template text, Markdown and descriptors never grant permission, mechanics, access, clock, spend or funding consent. An identity shown to a client is never client-granted authority. (inspection)
- **CPK-17** **Fail closed.** Any invalid item refuses the whole release. Nothing is defaulted, repaired or skipped.
- **CPK-18** **Source boundary.** Reads accept only regular files under the canonical root, with no symbolic link at any path component, no traversal, no backslash or empty component, and a byte bound checked against the bytes actually read. The caller supplies a **trusted, stable source directory**. This hardens ordinary reads of that tree; it is not an OS sandbox and does not guarantee containment if a hostile actor concurrently replaces ancestor directories.
- **CPK-19** **No side effects.** No database, network, provider, cache, clock or persistence. A release is read once and then serves concurrent readers without coordination. (inspection)

## Bounds

Reading a release consumes bounded memory and file reads; every limit refuses on excess. Lengths are UTF-16 units unless bytes are stated.

**Shared contractual limits** (owned elsewhere; this package must not exceed them):

| Value            | Limit                             | Owner                                                             |
| ---------------- | --------------------------------- | ----------------------------------------------------------------- |
| Template text    | 24,000 units, the direction bound | [Stories](../stories/REQUIREMENTS.md#bounds), product requirement |
| Release versions | 1 to 2,147,483,647                | Inventory schema (signed 32-bit integer)                          |

**Engineering policy** (adjustable here with evidence):

| Value                                           | Limit                                             |
| ----------------------------------------------- | ------------------------------------------------- |
| Descriptors (`releases.json`, `templates.json`) | 64 KiB each                                       |
| Body file                                       | 256 KiB                                           |
| Templates per catalogue                         | 1–64                                              |
| Titles, summaries, keys                         | title ≤ 160, summary ≤ 512; key `[a-z0-9-]{1,64}` |

Every read is limited to its own bound. A read allocates its file's opened size plus one byte and refuses a file whose size changes while it is read. The current release has five templates; that count is a content choice, not a product limit.

## Not required

These belong to other owners:

- Durable document storage and editions: [Document Collections](../../platform/document-collections/README.md).
- Story creation, configuration, and provenance columns: [Stories](../stories/REQUIREMENTS.md).
- Resolving and checking a profile release: [Storyteller](../storyteller/README.md) (`builtins.resolveRelease`).
- Catalogue HTTP reads and the `STARTER_CONTENT_DIR` setting: the API. Shipping `content/starter` in the image: the deployment owner.
- Actor authorization, funding and entitlement: Stories, Usage and Entitlements. This package has no actor.
- Editorial, IP and rights acceptance of authored content. A passing read is not legal clearance.
- Reusable worlds and optional rule packages remain intended product capabilities, owned by their product pages ([Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [mechanics](../../../docs/product/story/mechanics.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)). Their implementation is designed against the Library architecture.

Not required at all: a CMS, a database-backed catalogue, user-authored templates, a plugin system, a cache, hot reload, a publication path, instant global withdrawal (delisting takes effect when rollout finishes and is not an emergency legal withdrawal route), and a hostile-filesystem sandbox.
