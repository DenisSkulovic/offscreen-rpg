# Content packages

`@offscreen/content-packages` turns the reviewed starter release (prompt templates and prepared experiences) into validated, deterministic, stable values. It stores nothing and decides nothing about stories. The [requirements](#requirements) below are its contract; the authoring formats are in the [authoring runbook](../../../docs/runbooks/content-package-authoring.md). The package still contains the traditional world, rule and start importers, which are [pending retirement](#existing-implementation-pending-retirement).

## Requirements

The requirement set of this package, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). Product intent stays with its product owners ([entry and onboarding](../../../docs/product/experience/entry-and-onboarding.md), [Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)). The starter release model was selected in [SCP-D01 §4–§5](../../../work/designs/open/starter-content/E2-CANDIDATE.md#4-templates-and-prepared-experiences-release-data) and built by [W6-03](../../../work/changes/archive/2026-12/other/2026-12-07--w6-03-starter-content/CHANGE.md).

`(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the current behavior stays until its owner settles it. **Policy** marks a selected value that stays until it is changed with evidence through its owner.

### Purpose

Prepare and validate the starter release deterministically, so that downstream owners can show it, pin it and verify it. The consumers are the API, which reads the release once at boot and serves the catalogue, and Story Play, which resolves template and experience pins at quote and launch and re-verifies a prepared experience's bytes before publishing its opening.

### Required behavior

**Starter release.**

- `readStarterRelease(dir)` reads a starter tree once and returns the release, or refuses the whole tree. There is no partial release. It refuses an invalid descriptor or body, an item with no inventory entry (`release-unrecorded`), an item whose computed digest differs from its inventory entry (`release-mismatch`), a listed inventory entry whose item is absent (not built), an experience whose key differs from its directory name, and any read the [source boundary](#invariants) refuses.
- The release lists only `listed` templates and experiences, each with `key`, `version`, `digest`, `title` and `summary`; a template also carries its optional suggested profile key.
- An exact pin `{key, version, digest}` resolves to the listed item with that identity, or to `stale`. An unknown key, another version, another digest or a delisted item is `stale`. Resolution is never by "latest" and never by key alone. `getTemplate(key)` returns a listed template's text for display beside its pin.
- An item is withdrawn only by recording `listed: false`. Its pin then resolves `stale`; stories already created keep their own provenance and copies.

**Templates.** A template is editable creative input for the player's Story Prompt: key, version, title, summary, text and an optional suggested profile key. Its digest covers `[format, key, version, title, summary, bodyByteLength, bodySha256]`. The suggested profile key is a nonbinding hint outside the digest. The body is well-formed UTF-8, not blank and contains no NUL.

**Prepared experiences.** A prepared experience is a complete authored composition that needs no world or rule package. It has `START.md`, ordered supporting documents under `documents/`, an opening passage with its offered intentions, a per-domain invention maximum and recommended invention, a preset name, locks, and the exact recommended Storyteller profile release `{key, sourceSequence, digest}`. Validation refuses a recommended invention above its maximum in any domain and any lock other than `invention.<domain>`. Texts are UTF-8 with LF line endings, not blank and contain no NUL. The digest covers every authored field and byte, and `narrativeStartDigest` is exported so that a consumer can re-verify what it holds.

The invention domains, levels, presets and locks, and the direction bound that `START.md` and template text become, are defined by [Stories](../stories/REQUIREMENTS.md#required-behavior). This package validates release metadata against them; it does not define them.

**Inventory history.** Three obligations are distinct:

- **Maintainer obligation.** The inventory is append-only: a recorded `(kind, key, version)` keeps its digest forever, and changed content gets a new version and a new entry.
- **Historical verification.** Checking that a release keeps every earlier recorded entry and digest needs the earlier reviewed inventory, so it is a review-time or repository check, not a runtime one (not built; today held by review).
- **Runtime validation.** The reader proves only that the current tree agrees with the current inventory. It cannot prove historical consistency.

### Invariants

- **Determinism.** The same source bytes give the same prepared values and digests, whatever the file-system enumeration order.
- **Integrity.** A digest covers every field it is documented to cover. A pin resolves only to content whose computed digest equals it.
- **Stable values.** Every value a release returns is the same for the life of the process. No consumer can change what the release or another consumer later observes, whether by mutating a returned value or otherwise (not built: [known gaps](#known-gaps)).
- **No authority from content.** Template text, `START.md`, Markdown and descriptors never grant permission, mechanics, access, clock, spend or funding consent. A profile suggestion or recommendation never selects or grants a profile. A pin is an input to server verification, never client-granted authority.
- **Fail closed.** Any invalid item refuses the whole release. Nothing is defaulted, repaired or skipped.
- **Source boundary.** Reads accept only regular files under the canonical root, with no symbolic link at any path component, no traversal, no backslash or empty component, and a byte bound checked against the bytes actually read. The caller supplies a **trusted, stable source directory**. This hardens ordinary reads of that tree; it is not an OS sandbox and does not guarantee containment if a hostile actor concurrently replaces ancestor directories.
- **No side effects.** No database, network, provider, cache, clock or persistence. A release is read once and then serves concurrent readers without coordination.

### Bounds

Reading a release consumes bounded memory and file reads; every limit refuses on excess. Lengths are UTF-16 units unless bytes are stated.

**Shared contractual limits** (owned elsewhere; this package must not exceed them):

| Value | Limit | Owner |
| --- | --- | --- |
| Template text, `START.md` text | 24,000 units, the direction bound (`START.md` not enforced here: [known gaps](#known-gaps)) | [Stories](../stories/REQUIREMENTS.md#bounds), product requirement |
| Experience title | within the story title bound (1–200 code points) | [Stories](../stories/REQUIREMENTS.md#bounds) |
| Locks | ≤ 16 | Stories policy (CONVERGENCE §5.1) |

**Engineering policy** (adjustable here with evidence):

| Value | Limit |
| --- | --- |
| Descriptors (`releases.json`, `templates.json`, each `experience.json`) | 64 KiB each |
| Body file | 256 KiB |
| Templates per catalogue | 1–64 |
| Experience | 1–32 documents; 1–4 offered intentions (label ≤ 80, text ≤ 500) |
| Titles, summaries, keys | title ≤ 160, summary ≤ 512; key `[a-z0-9-]{1,64}` |

**Needs clarification (planner):** no aggregate limit bounds a whole release. Experience count, total bytes and retained memory are bounded only incidentally: by the 64 KiB inventory (roughly 400 entries) times about 8.5 MiB per experience. The current release is 72 KiB on disk. Its counts (five templates, one experience) are content choices, not product limits.

### Not required

These belong to other owners:

- Durable document storage and editions: [Document Collections](../../platform/document-collections/README.md). Publishing a prepared opening, mapping `selection_stale`, and re-verifying held bytes at quote and launch: [Story Play](../story-play/README.md).
- Story creation, configuration, provenance columns and effective creative settings: [Stories](../stories/REQUIREMENTS.md).
- Resolving and checking a profile release: [Storyteller](../storyteller/README.md) (`resolveBuiltinRelease`).
- Catalogue HTTP reads and the `STARTER_CONTENT_DIR` setting: the API. Shipping `content/starter` in the image: the deployment owner.
- Actor authorization, funding and entitlement: Stories, Usage and Entitlements. This package has no actor.
- Editorial, IP and rights acceptance of authored content ([SCP §6](../../../work/designs/open/starter-content/E2-CANDIDATE.md#6-engineering-fixtures-and-licensing)). A passing read is not legal clearance.
- Reusable worlds, optional rule packages, authored starting situations and world invention ceilings remain intended product capabilities, owned by their product pages ([Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md#library-sources-and-authored-experiences), [rules](../../../docs/product/gameplay/rules.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)). Their future implementation is designed against the renewed Library and gameplay architecture, not this package's legacy schemas.

Not required at all: a CMS, a database-backed catalogue, user-authored templates, a plugin system, a cache, hot reload, a publication path, instant global withdrawal (delisting takes effect when rollout finishes and is not an emergency legal withdrawal route), and a hostile-filesystem sandbox.

### Needs clarification

| Matter | Owner | Current behavior kept |
| --- | --- | --- |
| Starter release aggregate limit ([Bounds](#bounds)) | Planner | No aggregate limit |
| Whether release validation must refuse every value Stories refuses, and where it reads Stories' definitions | Planner, with Stories | Domains and levels mirrored here, with a Story Play equality test; presets and the `START.md` bound not checked |

## Existing implementation pending retirement

`src/world/`, `src/rules/` and `src/start/` hold the traditional world, rule and start v1 importers, with their source and prepared schemas, deterministic document IDs (`stableNamespacedDocumentId`) and Markdown helpers. They are not part of the requirements above. No production or tooling path reaches them; only their own tests do, over the engineering fixtures in `content/{worlds,rules,starts}`. The owner approved their retirement on 2026-12-09 ([CP-REQ-01](../../../work/changes/archive/2026-12/other/2026-12-09--cp-req-01-content-packages-requirements/CHANGE.md)); the removal is a separate Change. Until then they keep their current behavior and limits (512 KiB per file, 8 MiB per package, 4 MiB descriptors).

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/starter-release/` | Inventory rule and the release reader |
| `src/starter-templates/` | Template catalogue and digest |
| `src/narrative-start/` | Prepared experience schema, validation and digest |
| `src/shared/` | Bounded source reads and path and hash schemas; also Markdown and ID helpers used only by the importers |
| `src/world/`, `src/rules/`, `src/start/` | Traditional importers, pending retirement |

The only runtime dependency is `zod`.

## Public API and consumers

| Export | Consumer |
| --- | --- |
| `readStarterRelease`, `StarterRelease`, `StarterPin` | API boot and catalogue; Story Play quote, launch and prepared publication |
| `narrativeStartDigest`, `PreparedNarrativeStart` | Story Play re-verification (`publication/verify-prepared.ts`) |
| `INVENTION_DOMAINS`, `INVENTION_LEVELS` | Story Play equality test only; production code uses the Stories copy |
| Other starter schemas, formats, limits, `StarterReleaseError`, `contentHashSchema`, `logicalDocumentPathSchema` | Package tests only |
| Importer functions, schemas, limits and types; `stableNamespacedDocumentId`, `markdownTitle`, `markdownSections`, `documentAuthoritySchema`, `documentVisibilitySchema` | Importer tests only |
| `selectCompleteMarkdownSection`, `MarkdownSection` | None |

## Known gaps

- **Mutable held values.** The release object is frozen, but the summary arrays and the prepared templates and experiences it returns are shared mutable objects. No caller mutates them today. Story Play clones and re-hashes the experience texts before publishing, but its launch and quote take the title, invention values, locks, preset and recommended profile from the unverified held object.
- **Missing listed item.** A listed inventory entry whose files are absent is silently omitted, so deleting a directory withdraws an item without delisting it. A missing `experiences/` directory gives a raw `ENOENT`.
- **Historical verification.** Nothing checks the inventory against its earlier reviewed versions, so rewriting a recorded digest together with its content passes.
- **Validation weaker than launch.** A release can pass validation that every launch refuses: an unknown preset, duplicate locks, `START.md` above the direction bound, or NUL in an intention or title.
- **Transient read memory.** Each bounded read allocates its full limit (256 KiB for a starter body), and the returned slice keeps that allocation alive until validation ends.

## Build and test

```bash
pnpm exec turbo run test --filter=@offscreen/content-packages
```

This builds the package and runs its tests, including a read of the real `content/starter` release. Turbo's test inputs do not include `content/`, so a content-only edit can return a cached result.
