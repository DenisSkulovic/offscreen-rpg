# Gameplay Knowledge Refoundation E2 | current Change batch

**State:** G1–G4 owner-ratified 2026-11-28. [Independent readiness review 01](READINESS-REVIEW-01.md) at `03958283db33081f87e396913a24501b2ca5b12d`: 01–04 READY (dependency-gated); [targeted review 02](READINESS-REVIEW-02.md) at `7587cecd0457b431853bb9d726a855759747da58` closes H01 and clears 05. All five READY (dependency-gated); no further review absent material drift. Full-checkout preflight captured at that SHA: 18 owners, 76 headings, 119 incoming edges, eight moved ordinary edges, two preserved binding edges, five planning guards PASS; inherited wiki/Python findings retained. E1 accepted gameplay reference `94a267c74b6f6ce7c276d7c1f2420eaeca7b112a` verified identical. Refresh source/preflight before dispatch. No implementation commission, queue selection, runtime, paid or live operations. [Design](../../../designs/open/gameplay-knowledge-refoundation/README.md) · [target](../../../designs/open/gameplay-knowledge-refoundation/TARGET.md) · [source map](SOURCE-MAP.md).

**Integration:** main → `implementation/gameplay-knowledge-refoundation` (after readiness and commission, latest verified main containing accepted target and packets) → separate linked `change/pwr-e2-<id>-<slug>` worktrees → serialized joins → accepted whole slice to main. No primary-checkout switching by implementers, no force-reset or force-push. Use existing join lock, preserve shared catalog updates from target checkout, archive each packet before its join. Current main includes archived E1, Database Foundation and Worker Runtime work. Never reintroduce E1 open groups. Reconcile actual current-source changes before preparation and cutover; do not merge obsolete branch content over current main.

## Execution graph and ownership

| Change | Prerequisites | Exclusive authoring output | Join gate / successor |
| --- | --- | --- | --- |
| [PWR-E2-01](2026-11-28--pwr-e2-01-world-space-possessions/CHANGE.md) | Preparation, commission, refreshed source/preflight | `docs-next/product/gameplay/worlds-and-characters.md`; `docs-next/product/gameplay/space-and-movement.md`; `docs-next/product/gameplay/possessions-and-exchanges.md` | Source construction + archive; joint proof transferred to 05 |
| [PWR-E2-02](2026-11-28--pwr-e2-02-rules-actions-time/CHANGE.md) | Preparation, commission, refreshed source/preflight | `docs-next/product/gameplay/rules.md`; `docs-next/product/gameplay/actions-and-commitments.md`; `docs-next/product/gameplay/time-and-autonomy.md` | Source construction + archive; joint proof transferred to 05 |
| [PWR-E2-03](2026-11-28--pwr-e2-03-continuity-and-knowledge/CHANGE.md) | Preparation, commission, refreshed source/preflight | `docs-next/product/gameplay/continuity.md`; `docs-next/product/gameplay/knowledge-and-perspective.md` | Source construction + archive; joint proof transferred to 05 |
| [PWR-E2-04](2026-11-28--pwr-e2-04-navigation-and-scenarios/CHANGE.md) | Preparation, commission, refreshed source/preflight | `docs-next/product/gameplay/README.md`; `docs-next/product/gameplay/acceptance-scenarios.md`; `docs-next/product/gameplay/long-life-benchmark-playthroughs.md` | Source construction + archive; joint proof transferred to 05 |
| [PWR-E2-05](2026-11-28--pwr-e2-05-canonical-cutover/CHANGE.md) | H01 targeted re-review PASS, all 01–04 archived and joined, exact staging inventory, current source | Sole canonical writer; seven replacements, four creates, dependent routes, custody retirement | Joint semantic/editorial and graph proof, close/archival/join |

01–04 are independently READY and can dispatch concurrently after their own preparation, refreshed source and commission prerequisites; 05 requires all four authoring joins and its assigned cutover gates. Preserve IR-M01 historical quiet-repeat fixture SHA, reported 6/6 and evidence limits in Time and autonomy / Bounded plans for absence (no fixture restoration); IR-L01 planning capture now recorded, refreshed dispatch capture remains required. The proposed fallback benchmark warning is intentionally nonblocking. All four use frozen destination headings and source map; no sibling draft dependency. One accountable coordinator per Change; no broad research or design by authoring children. Shared catalogs and group status may change only through serialized coordinator joins. The acceptance lead, not authoring worker, performs joint reader/proof acceptance at 05. No runtime qualification.

## Branch preparation and immutable inputs

The authorized integration custodian alone creates and owns `docs-next/README.md`. Before 01–04, use the separate branch-only preparation patch (not on main): promote the ratified campaign configuration to Rules / Campaign configuration, reconcile the exact neighboring product/technical scope paragraphs and create the custody README. This is the only permitted preparatory canonical edit; no article rewrite in preparation. No new canonical gameplay article before cutover. Record actual main/branch SHA, input and promoted blob hashes, preflight report path/hash, exact initial stage inventory (only custody README), physical directory entries and readiness/commission receipts. Require absence of foreign/untracked/ignored files and symlinks. The initial stage must be empty before preparation; after preparation it contains exactly the custodian README. Refuse stale canonical sources, material semantic drift or unexpected stage entries. The branch-only patch is not the ratification or commission.

Reference for authors is the verified pre-promotion main revision plus exact promoted rules and adjacent scope. For already unchanged sources read the frozen original SHA; never edit them during authoring. All relative links are authored as if under final `docs/product/gameplay/`; do not route canonical discovery to drafts. Preserve selected meaning, technical fences and source/evidence tiers. Compose new concept-led explanations, with a concrete positive and negative and useful cross-links where warranted; no requirement to erase good source prose. Exact mapped anchors, no duplicate heading IDs or binding owners. Do not copy case-specific evidence into invented universal policy.

The stage contains exactly twelve ordinary files before cutover: custody README and eleven drafts listed below. Verify Git blob hashes against each accepted authoring join, and directory contents including hidden/ignored entries. Allowed directories are `docs-next`, `docs-next/product`, `docs-next/product/gameplay` only. No symlinks, foreign entries or recursive deletion. The custodian records physical absence after removing only the known files and empty directories. All author lanes are forbidden to edit or retire custody README or another lane's draft. 05 owns actual graph capture and canonical write set; retain immutable receipt and compare exact current source before cutover. No next Change selection on behalf of owner.

## Exact staging inventory

- `docs-next/README.md`
- `docs-next/product/gameplay/README.md`
- `docs-next/product/gameplay/acceptance-scenarios.md`
- `docs-next/product/gameplay/actions-and-commitments.md`
- `docs-next/product/gameplay/continuity.md`
- `docs-next/product/gameplay/knowledge-and-perspective.md`
- `docs-next/product/gameplay/long-life-benchmark-playthroughs.md`
- `docs-next/product/gameplay/possessions-and-exchanges.md`
- `docs-next/product/gameplay/rules.md`
- `docs-next/product/gameplay/space-and-movement.md`
- `docs-next/product/gameplay/time-and-autonomy.md`
- `docs-next/product/gameplay/worlds-and-characters.md`

## Joint acceptance and retirement

05 performs populated-tree isolation before mutation and proves post-cutover absence. Baseline is actual clean pre-cutover graph and raw issue multisets; planning preflight retained for provenance. Reconcile current main before final publication, preserve changed unrelated contracts; no unrelated inherited debt repair. Source-level independent semantic/editorial review with fixed specimens and reader journeys, no new runtime or paid proof. Close guard and actual reconciliation ledger before archive. Acceptance lead/owner integrates Design to main only after all Changes archived and joined and joint proof passes; final candidate drift rechecked and actual scoped checks repeated. E1 AR-M01 reader partition addressed by this wave, AR-M02 product-level initial configuration policy addressed while exact supported adapters/mode migration remain deferred, other nonblocking dispositions remain intact. No speculative new Design for those deferred implementation choices.
