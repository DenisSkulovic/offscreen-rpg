# Content packages

`@offscreen/content-packages` turns reviewed, authored content files into validated, deterministic, immutable values. It reads the starter release (prompt templates and prepared experiences) and prepares traditional world, rule and start bundles. It stores nothing and decides nothing about stories. The [requirements](#requirements) below are its contract; the authoring formats are in the [authoring runbook](../../../docs/runbooks/content-package-authoring.md).

## Requirements

The requirement set of this package, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). Product intent stays with its product owners ([entry and onboarding](../../../docs/product/experience/entry-and-onboarding.md), [Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md), [rules](../../../docs/product/gameplay/rules.md)). The starter release model was selected in [SCP-D01 §4–§6](../../../work/designs/open/starter-content/E2-CANDIDATE.md#4-templates-and-prepared-experiences-release-data) and built by [W6-03](../../../work/changes/archive/2026-12/other/2026-12-07--w6-03-starter-content/CHANGE.md).

`(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the current behavior stays until its owner settles it. **Policy** marks a selected value that stays until it is changed with evidence through its owner.

### Purpose

Prepare and validate authored content deterministically, so that downstream owners can show it, pin it and verify it. The consumers are the API, which reads the starter release once at boot and serves the catalogue, and Story Play, which resolves template and experience pins at quote and launch and re-verifies a prepared experience's bytes before publishing its opening. The traditional world, rule and start preparation has no current consumer ([Needs clarification](#needs-clarification)).

### Required behavior

**Starter release.**

- `readStarterRelease(dir)` reads a starter tree once and returns the release, or refuses the whole tree. There is no partial release. It refuses an invalid descriptor or body, an item with no inventory entry (`release-unrecorded`), an item whose computed digest differs from its inventory entry (`release-mismatch`), an experience whose key differs from its directory name, and any read the [source boundary](#invariants) refuses.
- The release lists only `listed` templates and experiences, each with `key`, `version`, `digest`, `title` and `summary`; a template also carries its optional suggested profile key.
- An exact pin `{key, version, digest}` resolves to the listed item with that identity, or to `stale`. An unknown key, another version, another digest or a delisted item is `stale`. Resolution is never by "latest" and never by key alone. `getTemplate(key)` returns a listed template's text for display beside its pin.
- An item is withdrawn by recording `listed: false`. Its pin then resolves `stale`; stories already created keep their own provenance and copies.

**Templates.** A template is editable creative input for the player's Story Prompt: key, version, title, summary, text and an optional suggested profile key. Its digest covers `[format, key, version, title, summary, bodyByteLength, bodySha256]`. The suggested profile key is a nonbinding hint outside the digest. The body is well-formed UTF-8, not blank and contains no NUL.

**Prepared experiences.** A prepared experience is a complete authored composition that needs no world or rule package. It has `START.md`, ordered supporting documents under `documents/`, an opening passage with its offered intentions, a per-domain invention maximum and recommended invention, a preset name, locks, and the exact recommended Storyteller profile release `{key, sourceSequence, digest}`. Validation refuses a recommended invention above its maximum in any domain and any lock other than `invention.<domain>`. Texts are UTF-8 with LF line endings, not blank and contain no NUL. The digest covers every authored field and byte, and `narrativeStartDigest` is exported so that a consumer can re-verify what it holds.

**Traditional world, rule and start preparation.** Kept as an existing capability while its scope is unsettled ([Needs clarification](#needs-clarification)).

- A world bundle is prepared from supplied files or a directory. It requires `WORLD.md` as its orientation, accepts Markdown and `.txt` (renamed `.md`), skips and reports hidden and non-text directory entries, and defaults each document to `lore`, `canon` and `player-known` unless declared.
- A rule bundle is prepared from supplied pages or a `rule-package.json` directory. It requires `RULES.md` as a compact orientation, an exact engine adapter identity and version, a license with name, source URL and attribution, and at least one topic per page.
- A start bundle is prepared from a `start-package.json` directory. It requires `START.md` as initial canon, exactly one rule reference, at most eight world references and an activation class per document. A private possibility stays noncanonical and Storyteller-private; an executable obligation is a canonical, typed JSON world obligation; Markdown declares no schema and JSON requires one.
- Each prepared document gets a deterministic document ID derived from its namespace, owner ID and path. The output is validated against its prepared schema before it is returned.

### Invariants

- **Determinism.** The same source bytes give the same prepared value, digest and document IDs, whatever the file-system enumeration order.
- **Integrity.** A digest covers every field it is documented to cover. A recorded `(kind, key, version)` never changes its digest; changed content needs a new version and a new inventory entry. A pin resolves only to content whose computed digest equals it.
- **Immutability.** A value the release returns does not change for the life of the process, and no consumer can alter what later reads or resolutions return. Not enforced today ([known gaps](#known-gaps)).
- **Withdrawal only by delisting.** A listed inventory entry whose item is absent refuses the release (not built; derived from SCP §4 "retirement is delisting"; today the item is silently omitted, see [known gaps](#known-gaps)).
- **No authority from content.** Template text, `START.md`, Markdown and descriptors never grant permission, mechanics, access, clock, spend or funding consent. A profile suggestion or recommendation never selects or grants a profile. A pin is an input to server verification, never client-granted authority.
- **Fail closed.** Any invalid item refuses the whole release or bundle. Nothing is defaulted, repaired or skipped silently, apart from the documented world-directory skip.
- **Source boundary.** Reads accept only regular files under the canonical root, with no symbolic link at any path component, no traversal, no backslash or empty component, and a byte bound checked against the bytes actually read. The caller supplies a **trusted, stable source directory**. This hardens ordinary reads of that tree; it is not an OS sandbox and does not guarantee containment if a hostile actor concurrently replaces ancestor directories.
- **Purity.** No database, network, provider, cache, clock or persistence; the only runtime dependency is `zod`. A release is read once and then serves concurrent readers without locking.

### Bounds

Every limit refuses on excess. Values are **policy**, except where a row names a contract; changing one needs separate authorization. Lengths are UTF-16 units unless bytes are stated.

| Scope | Limit |
| --- | --- |
| Starter descriptors (`releases.json`, `templates.json`, each `experience.json`) | 64 KiB each |
| Starter body file | 256 KiB |
| Template text | 24,000 units: the Story Prompt bound a template becomes (contract with [Stories](../stories/README.md)) |
| Templates per catalogue | 1–64 |
| Experience | 1–32 documents; 1–4 offered intentions (label ≤ 80, text ≤ 500); ≤ 16 locks |
| Titles, summaries, keys | title ≤ 160, summary ≤ 512; key `[a-z0-9-]{1,64}` |
| Traditional bytes | 512 KiB per authored file; 8 MiB aggregate per package; descriptor ≤ 4 MiB, outside the aggregate |
| Traditional counts | ≤ 256 world or rule files; ≤ 512 start documents; ≤ 8 world references; `RULES.md` ≤ 16 KiB; ≤ 256 sections per document |

**Needs clarification (planner):** the starter release has no aggregate bound. Experience count, total bytes and retained memory are bounded only incidentally: by the 64 KiB inventory (roughly 400 entries) times about 8.5 MiB per experience. The current release is 72 KiB on disk. Its counts (five templates, one experience) are content choices, not product limits.

### Not required

These belong to other owners:

- Durable document storage and editions: [Document Collections](../../platform/document-collections/README.md). Publishing a prepared opening, mapping `selection_stale`, and re-verifying held bytes at quote and launch: [Story Play](../story-play/README.md).
- Story creation, configuration, provenance columns, effective creative settings, and the invention and preset vocabulary: [Stories](../stories/README.md).
- Resolving and checking a profile release: [Storyteller](../storyteller/README.md) (`resolveBuiltinRelease`).
- Catalogue HTTP reads and the `STARTER_CONTENT_DIR` setting: the API. Shipping `content/starter` in the image: the deployment owner.
- Actor authorization, funding and entitlement: Stories, Usage and Entitlements. This package has no actor.
- Editorial, IP and rights acceptance of authored content ([SCP §6](../../../work/designs/open/starter-content/E2-CANDIDATE.md#6-engineering-fixtures-and-licensing)). A passing read is not legal clearance.

Not required at all: a CMS, a database-backed catalogue, user-authored templates, a plugin system, a cache, hot reload, a publication path, instant global withdrawal (delisting takes effect when rollout finishes and is not an emergency legal withdrawal route), and a hostile-filesystem sandbox.

### Needs clarification

| Matter | Owner | Current behavior kept |
| --- | --- | --- |
| Whether traditional world, rule and start preparation stays a supported capability, and in what form, given product intent for rule packages, reference libraries and world maxima | Owner | All three importers, their schemas and deterministic document IDs stay; no product route reaches them |
| Starter release aggregate bound ([Bounds](#bounds)) | Planner | No aggregate limit |
| Where release validation takes the invention and preset vocabulary from | Planner, with Stories | Domains and levels mirrored here, a Story Play test asserts equality; presets not checked |

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/starter-release/` | Inventory rule and the release reader |
| `src/starter-templates/` | Template catalogue and digest |
| `src/narrative-start/` | Prepared experience schema, validation and digest |
| `src/world/`, `src/rules/`, `src/start/` | Traditional source preparation and prepared schemas |
| `src/shared/` | Bounded source reads, path and document schemas, deterministic IDs, Markdown metadata |

## Public API and consumers

| Export | Consumer |
| --- | --- |
| `readStarterRelease`, `StarterRelease`, `StarterPin` | API boot and catalogue; Story Play quote, launch and prepared publication |
| `narrativeStartDigest`, `PreparedNarrativeStart` | Story Play re-verification (`publication/verify-prepared.ts`) |
| `INVENTION_DOMAINS`, `INVENTION_LEVELS` | Story Play equality test only; production code uses the Stories copy |
| Other starter schemas, formats, limits and `StarterReleaseError` | Package tests only |
| `prepare{World,Rule}Package[Directory]`, `prepareStartPackageDirectory`, their source and prepared schemas, limits and types | Package tests only, over the engineering fixtures in `content/{worlds,rules,starts}` |
| `stableNamespacedDocumentId`, `markdownTitle`, `markdownSections` | Traditional preparation only |
| `selectCompleteMarkdownSection`, `MarkdownSection` | None |

## Known gaps

- **Mutable held values.** The release object is frozen, but the summary arrays and the prepared templates and experiences it returns are shared mutable objects. No caller mutates them today. Story Play clones and re-hashes the experience texts before publishing, but its launch and quote take the title, invention values, locks, preset and recommended profile from the unverified held object.
- **Missing listed item.** A listed inventory entry whose files are absent is silently omitted, so deleting a directory withdraws an item without delisting it. A missing `experiences/` directory gives a raw `ENOENT`.
- **Append-only inventory held by review.** The reader checks the current inventory only, so rewriting a recorded digest together with its content passes. The rule against it is in the runbook and review.
- **Validation weaker than launch.** A release can pass validation that every launch refuses: an unknown preset, duplicate locks, `START.md` above the Story Prompt bound, or NUL in an intention or title.
- **Locale-dependent order.** Traditional bundles sort entries with `localeCompare` in the default locale, so entry order can differ between environments with different ICU locales.
- **Transient read memory.** Each bounded read allocates its full limit (256 KiB for a starter body), and the returned slice keeps that allocation alive until validation ends.
- **Document ID shape.** Document IDs set the UUID version-5 bits over a truncated SHA-256; they are not RFC 9562 version-5 UUIDs. No current consumer stores or compares them.

## Build and test

```bash
pnpm exec turbo run test --filter=@offscreen/content-packages
```

This builds the package and runs its tests, including a read of the real `content/starter` release. Turbo's test inputs do not include `content/`, so a content-only edit can return a cached result.
