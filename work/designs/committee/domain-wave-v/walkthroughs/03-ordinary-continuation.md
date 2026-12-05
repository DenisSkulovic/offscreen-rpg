# 03 | Ordinary continuation and working-document lifecycle

**Standing:** shared illustrative candidate. [Standing](README.md); see [02](02-opening-passage.md) and [05](05-narrative-representation.md). Starting point: first passage published, exact story collection edition 1 in this example. Player chooses to investigate the noise near the pier. Story Play binds exact publication/option and participant; one admitted decision, attempts may retry only that decision under explicit applicable authority. No provider call on ordinary reads/reload.

## Initial context for the next task

Fresh agent task with exact profile/config, selected choice and current passage/situation. Include concise list of available collections (own + adopted sources, no full bodies). The at-hand set may contain `creative-direction.md`, `setting.md`, `characters/bob.md`, `locations/the-lagoon.md` and prior consequential documents. What should the first at-hand set be? Compare (A) no persistent availability beyond small orientation, (B) deterministic availability from accepted setup/initialization docs and recent selected changes, (C) simple bounded host-managed inventory with successful parent read/edit observations and optional explicit retention. Do not preload every body or unbounded inventory. No fixed 50-doc/4-turn policy or mandatory writer housekeeping. If initialization used same task, exact working refs are not yet canonical; only after admission capture legitimate committed references.

Separate availability from presentation of title, materialized/read body, inclusion in actual model request and usefulness. They are distinct observations, not necessarily persistent fields. A read may make an exact reference conveniently available; an available reference never grants access. A document can remain in the collection while on the desk. Clean reference eviction is not deletion or writeback. A child read is not a parent read. See [04](04-research-and-recall.md) for actual read/message comparison.

## Working view and concrete operations

Example after opening: `characters/steve.md` v1 says “Trusts Bob”; writer reads relevant range, optionally lazy-checks out privately on first edit (exact base v1). `edit_document` changes sentence to “Increasingly suspicious of Bob.” A later read in working view returns current working text; explicit committed read returns v1. A read of a huge external source returns selected bounded range, never grants write access. Path is a human label, stable identity and exact base resolved by code. No wholesale source checkout or full copy-on-read requirement. Explicit proposed canonical delete/rename differs from deleting scratch or closing reference.

```text
Initial committed edition 1           Private attempt working changes
characters/steve.md @ v1              M characters/steve.md (base v1)
characters/bob.md @ v1                M characters/bob.md (base v1)
locations/the-lagoon.md @ v1           A locations/the-pier.md
manuscript/0001.md @ v1               A manuscript/0002.md
                                      A writer-notes/future-conflict.md
                                      scratch/alternative-ending.md
                                      scratch/dialogue-ideas.md
```

Proposed writing workflow: investigate if needed, brainstorm in scratch if useful, develop coherent passage, update only consequential knowledge, revise, inspect change set. A private idea about future conflict may deserve durable private retention but is not current established fact. Compare explicit selected handles (`include` / `privateRetain` in older candidate) with explicit submission of eligible intended changes after review/discard. No literal Git repo/staging engine, compulsory diff tool, path-based privilege or implicit all-files publish. Exact source, base, content and selected working stamps captured by trusted host. A passage may be text terminal output or a selected working file: select with CAM/FND after actual tool/terminal examples. No independently editable duplicate passage text.

## Publication and next state

Illustrative submission:

```text
Passage: manuscript/0002.md
Include: characters/steve.md, characters/bob.md, locations/the-pier.md
Retain as private knowledge: writer-notes/future-conflict.md
Not included: scratch/alternative-ending.md, scratch/dialogue-ideas.md
```

Application validates intended changes and passage representation/interaction, closes creative mutation for exact selection, stages immutable objects outside the SQL transaction and uses the existing owner-controlled atomic collection + Story Play publication seam. Preserve live attempt fence, current consuming-resource authority and finance cutoff/unknown-outcome recovery. No claim that sample paths themselves authorize classification; trusted policy controls disclosure. Committed edition 2 contains accepted documents, manuscript, current knowledge and private plans in their appropriate projections. Previous exact versions remain historical. No implicit scratch or rejected alternatives admitted. Known settled unselected scratch may be disposed under actual lifetime policy; unresolved/selected bytes and effect receipts retained until safe.

After commit, update clean availability through simple host-managed policy (candidate signals: actual successful parent read/edit, recent accepted changes, optional narrow retention hints). Do not demand top-ten usefulness ranking, mandatory pin/unpin, show recently evicted list or make housekeeping an extra model call. Compare metadata-only cross-task set + isolated mutable attempt files with persistent writable desk + attempt root. For intentionally unfinished drafts, do not automatically discard meaningful work or treat it as canon; decide explicit private retention and base validation using [06](06-long-running-story.md). Failed/unknown attempt must not silently update shared settled working state.

## Concrete checkpoints to capture in subsequent design

Before and after every operation, show document identity/version/range or working stamp, at-hand inventory, actual model-visible content, changed files, intended selection, publication/checkpoint and next context. Inspect same exact reads, overlapping reads, edit followed by read, clean eviction and re-discovery. WSP/RET/FND own candidate message/availability seams; CAM owns intended creative outcome; LIB owns committed versions. No package boundary asserted by this walkthrough.
