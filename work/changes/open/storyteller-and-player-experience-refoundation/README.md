# Storyteller and Player Experience Refoundation E3 | current Change batch

**State:** X1–X3 owner-ratified 2026-11-29 at persisted target blob `d1a374cdf60474a942eb474faf9f8baaf0181567`, main `e312d64f2e1cd7d1ebdb8986296e7cd8d406c959`. All five Changes READY (dependency-gated); [independent verdict 01](READINESS-REVIEW-01.md). Initial full-checkout preflight captured at `54f1c6594dd93aeb2b77a7f76395c91f42e56d3c`: 12 owners, 79 headings, 125 incoming rows, 138 occurrences, 20 moved rows, five unchanged typed rows, zero drift or unresolved mappings. Four missing-owner guard defects corrected; refreshed preflight and independent readiness PASS at `27e6a4cb2531b1725dd6e54039c2c8f5699fbdf8`; five planning guards passed; no authoring commission, queue change, live operations or provider spend. [Design](../../../designs/open/storyteller-and-player-experience-refoundation/README.md) · [target](../../../designs/open/storyteller-and-player-experience-refoundation/TARGET.md) · [source map](SOURCE-MAP.md) · [preflight](PREFLIGHT.md) · [acceptance](../../../designs/open/storyteller-and-player-experience-refoundation/ACCEPTANCE.md).

## Execution graph

| Change | Prerequisites | Exclusive stage / outcome |
| --- | --- | --- |
| [PWR-E3-01](pwr-e3-01-storyteller-craft/CHANGE.md) | Preparation receipt, readiness, commission, exact frozen sources | `docs-next/product/storyteller/README.md`; `docs-next/product/storyteller/behavior-and-quality.md`; `docs-next/product/storyteller/memory-and-continuity.md` |
| [PWR-E3-02](pwr-e3-02-creative-workspace/CHANGE.md) | Preparation receipt, readiness, commission, exact frozen sources | `docs-next/product/storyteller/library-and-workbench.md`; `docs-next/product/storyteller/profiles-and-settings.md` |
| [PWR-E3-03](pwr-e3-03-player-journey/CHANGE.md) | Preparation receipt, readiness, commission, exact frozen sources | `docs-next/product/experience/entry-and-onboarding.md`; `docs-next/product/experience/navigation-and-stories.md`; `docs-next/product/experience/play-and-decisions.md`; `docs-next/product/experience/return-and-journal.md` |
| [PWR-E3-04](pwr-e3-04-expressive-experience/CHANGE.md) | Preparation receipt, readiness, commission, exact frozen sources | `docs-next/product/experience/README.md`; `docs-next/product/experience/design-system-and-expression.md`; `docs-next/product/experience/presentation.md`; `docs-next/product/experience/settings-and-accessibility.md` |
| [PWR-E3-05](pwr-e3-05-canonical-cutover/CHANGE.md) | All 01–04 archived and joined, exact stage, readiness, commission | Canonical publication, two retired product paths, dependent repair, joint proof and closure |

01–04 are independent; no sibling draft dependencies after heading freeze. 05 depends on all four joined source receipts. One coordinator per Change; shared branch join lock serializes joins. Each author task one page. No broad investigations, runtime tests, model calls or architecture invention by Cursor. Joint proof is owned by 05 and acceptance lead, not a construction gate. Implementation readiness verified; dispatch remains gated by shared preparation and explicit commission.

## Branch preparation and custody

After readiness and explicit commission the integration custodian creates `implementation/storyteller-and-player-experience-refoundation` from current main containing reviewed packets. Preserve main and unrelated worktrees; individual Change branches from latest Design tip, linked worktrees, branch guard using `node scripts/repo-tools/change-branch-guard.mjs --change PWR-E3-XX --target implementation/storyteller-and-player-experience-refoundation --design storyteller-and-player-experience-refoundation` with exact ID. Use repository workflow, no primary checkout switching by authors or force operations. The custodian exclusively performs the [branch-only semantic promotion](SOURCE-MAP.md#branch-only-semantic-promotion--custodian-before-authoring), owns `docs-next/README.md` for 05, and records exact preparation commit, original/promoted hashes, preflight SHA/report and readiness/commission. This is shared preparation, not a 05 dependency cycle. Require `docs-next/` absent physically and in Git first; after prep only one ordinary custody README, no ignored/untracked/hidden/symlinks. README identifies design, base, noncanonical status, stage-to-final path map and retirement after 05. No other actor edits it. Freeze its blob. Source-only construction writes exclusively to named paths, relative links as in final `docs/`; no canonical discovery into drafts. Before authoring compare all twelve source blobs against frozen main (or exact approved narrow promotion), actual main/branch and dirty paths. Affected semantic drift returns to planner; unrelated engineering may continue.

## Exact staging inventory

Fourteen ordinary files, only corresponding ancestor directories. No foreign, ignored or untracked entries, symlinks, unexpected directory or custody drift may be removed. 05 verifies all draft blobs against accepted lane receipts and the README blob, runs populated-tree discovery isolation, copies exact bytes into thirteen canonical article paths, retires exactly two product paths after transfer and preservation, deletes only these fourteen stage files, then rmdir empty known ancestors. No recursive deletion. Post-cutover `docs-next/` absent physically and from Git.

- `docs-next/README.md`
- `docs-next/product/storyteller/README.md`
- `docs-next/product/storyteller/behavior-and-quality.md`
- `docs-next/product/storyteller/memory-and-continuity.md`
- `docs-next/product/storyteller/library-and-workbench.md`
- `docs-next/product/storyteller/profiles-and-settings.md`
- `docs-next/product/experience/entry-and-onboarding.md`
- `docs-next/product/experience/navigation-and-stories.md`
- `docs-next/product/experience/play-and-decisions.md`
- `docs-next/product/experience/return-and-journal.md`
- `docs-next/product/experience/README.md`
- `docs-next/product/experience/design-system-and-expression.md`
- `docs-next/product/experience/presentation.md`
- `docs-next/product/experience/settings-and-accessibility.md`

## Final integration and proof

05 owns exact target inventory and all bounded dependent repairs in source map plus preflight manifest. Sync latest main safely before final clean qualification; compare frozen/current/target semantics and preserve concurrent edits. Recheck exact clean SHA and repeat affected proof if candidate content changes. Do not join 05 until independent acceptance lead and owner approve exact candidate; archive each constituent packet after its own assigned gate and before serialized join, verify archive present/open absent. At whole-design closure archive group and Design, reconcile catalogs, ledger and obligations before main integration; no direct constituent main join. Only Critical/High block affected scope. Record nonblocking findings in durable owner, preserve E2 three accepted search limitations, no search-tool changes or unrelated wiki debt cleanup.
