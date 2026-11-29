# PWR-E2-05 | joint wiki proof

**Status:** T01–T03 executed, then a bounded editorial reconciliation. Owner acceptance of the corrected candidate NOT RUN. T04 NOT RUN.

## Editorial reconciliation receipt

Acceptance-lead assessment of `dd5f0d1dd80cc4484e9c2f95f32e7bcd5b4eee66`: no material architectural or semantic blocker. Corrections under T03:

- `docs/product/README.md` replaces the future M01 partition sentence with the delivered E2 gameplay partition and links [Gameplay knowledge](../../../../../docs/product/gameplay/README.md).
- `docs/product/gameplay/knowledge-and-perspective.md` routes the remote-cutaway limit to `space-and-movement.md#places-scenes-and-cinematic-presentation`.
- Context and cost labels the modest memory demonstration as a proof target, not observed capability. STATUS remains the evidence record. Limitations on whole-history injection, first-playable scope, and unproven restart behavior stay.

The first scoped comparison below was captured on a dirty tree while the three editorial edits were uncommitted. It is history, not the acceptance evidence.

Clean verification at accepted SHA `a6514c71a10b8521ab3db4f42eb3f8e7d8d56360`, dirty false, compared with pre-cutover `4119d85fc9f646f719801ab9b85c3d6867aac7ee`: wiki-health exit 1, content-health exit 0, `check_docs.py` exit 1, plan guard exit 0, `git diff --check` exit 0. Issue identities 70 before and 70 after. The added set and the removed set are both empty. That clean comparison is the acceptance evidence.

Dirty-tree capture, retained as history: the same exits and the same empty added and removed sets, while `docs/product/README.md`, `knowledge-and-perspective.md`, and the group register were still uncommitted.

### Semantic specimens

Source-inspected on the corrected articles. Not an owner acceptance and not a runtime result.

| Specimen | Result | Anchor |
| --- | --- | --- |
| Bodyless / clockless | PASS | `rules.md#campaign-configuration`; `worlds-and-characters.md#flexible-settings-and-protagonists` |
| Partial package with timed prerequisite | PASS | `rules.md#campaign-configuration` refuses a missing timing contract |
| Instant versus two-day journey | PASS | `time-and-autonomy.md#pace`; instant is not clockless |
| Mid-story change | PASS | campaign pins survive ordinary settings; migration is separate |
| Five coins | PASS | `possessions-and-exchanges.md#a-worked-exchange` |
| Prepared opportunity and absence | PASS | `actions-and-commitments.md#activity-history-and-resumption`; `time-and-autonomy.md#bounded-plans-for-absence` |
| Paused travel | PASS | `space-and-movement.md#space-movement-and-maps`; `time-and-autonomy.md#pause-and-resume` |
| Saved roll and same commitment | PASS | `rules.md#visible-rolls-and-activity-history`; `actions-and-commitments.md#activity-history-and-resumption` |
| Rumor and absent retrieval | PASS | `knowledge-and-perspective.md#knowledge-and-perspective`; `#context-and-cost` |
| H01 recall transfer | PASS | provenance span in `context-selection-and-recall.md#storyteller-facing-memory-tools`; spending file unchanged; product page links both technical owners and does not copy the implementation contract |
| Historical fork | PASS | `continuity.md#committed-history-and-independent-forks` |
| Solo and benchmarks | PASS | Harbor headings retained; benchmark page does not claim a passed run |

### Reader journeys

`wiki:find` at the prior candidate, rechecked in kind after these edits. Weak first hits are retrieval-quality limitations. The search engine was not changed.

| Question | Correct owner | Automated first hit | Navigation |
| --- | --- | --- | --- |
| Who owns an item | `possessions-and-exchanges.md#ownership-and-quantity` | Experience principles, “who owns each reader promise” | Detour: the word “owns” matches a reader-promise table. Product README question row and the gameplay hub link the possession article. Nonblocking. |
| What an actor knows | `knowledge-and-perspective.md#knowledge-and-perspective` | That heading | Direct. |
| Where an interrupted journey stands | `space-and-movement.md#space-movement-and-maps` and `time-and-autonomy.md#pause-and-resume` | Gameplay hub, “Reader path, interrupted journey” | Hub is the correct entrance and points at space and time. Nonblocking that the spatial heading is not rank 1. |
| Who admits a consequence | `rules.md#authority-split` and `actions-and-commitments.md#from-intention-to-continuation` | `time-and-autonomy.md#clock-consequences-and-narration` | Detour: “consequence” matches the clock section, which correctly separates narration from admission. Follow Rules and Actions from the hub. Nonblocking. |
| What is actually implemented | `STATUS.md` | Living Book POC, then vision first-playable target; STATUS is the status companion | Product README states STATUS holds demonstrated capability. Nonblocking that the normative rank is a historical POC page. |

**Status:** T01–T03 executed on `implementation/gameplay-knowledge-refoundation`. Editorial acceptance of this corrected candidate NOT RUN. T04 NOT RUN. Pre-cutover clean SHA `4119d85fc9f646f719801ab9b85c3d6867aac7ee` includes main `b10003dc1bb6b93a3ffdfbe696d0e0a8d2b68833`. Stage discovery before deletion: zero `docs-next` nodes and edges. Twelve files retired; `docs-next` absent. H01 provenance span replaced in `docs/technical/storyteller/context-selection-and-recall.md`; spending owner unchanged. Plan guard exit 0. Human semantic acceptance remains with the acceptance lead and owner. Source-level documentation acceptance, no runtime, cluster or provider proof.

## Populated stage and retirement

At clean Design tip before mutation record full SHA, exact tracked/physical paths, each blob, custodian README hash, prior authoring joins and current main drift. Require exactly the twelve ordinary files in [group register](../README.md#exact-staging-inventory), only their ancestor directories, no symlink, ignored or foreign entries. Run default `pnpm wiki:health --json`, `pnpm wiki:content-health --json`, `python3 scripts/check_docs.py`. Retain raw stdout/stderr, exits, graph, metrics and issue JSON. Graph repoSha equals clean HEAD and dirty false. Every node id, ordinary edge endpoint and typed edge endpoint excludes `docs-next/`; no stage findings in default content/Python. Verify maintained discovery roots unchanged. Fail before deletion if any discovered stage, missing output, foreign content or current semantic contradiction. An inherited nonzero raw exit is not automatically a scoped failure. Only after PASS copy exact drafts, delete exact authorized files and rmdir empty directories. Post-cutover `git ls-files docs-next/` empty and `test ! -e docs-next` succeeds, no tracked/untracked/ignored residue; verify seven replacements/four new canonical articles and actual changed-file allowlist. No canonical deletion.

## Joint semantic and reader matrix

Read all eleven actual articles at the exact candidate, compare every old section/claim from source map and G1–G4. Verify the seven moved sections with exact destination headings and unique conserved sentences; remaining same-page claims retain meaningful anchor. Record each specimen PASS/FAIL/NOT RUN with actual source anchors and adverse evidence. Do not use human preference as proof of runtime.

| Specimen | Required inference | Reject if |
| --- | --- | --- |
| Bodyless observer or narrative-only clockless | No mandatory sheet, body, dice, precise clock; history/agency/visibility remain | Old schema made universal |
| Partial rule package with timed prerequisite | Clockless permitted only when dependencies allow; current typed offer requires admitted time | Unsupported combination or API silently admitted |
| Instant vs 1:1 two-day journey | Same fictional duration/cost/dice and ordered settlement, real wait differs; instant not clockless | Reroll or early arrival |
| Mid-story change | Creative/profile/explicit pace edits as existing policy, packages and participation initially pinned; separately designed migration; form change within supported package remains admitted gameplay | Toggle drops receipts, obligations, injuries or authority; fork bypasses pin |
| Five coins, purchase three, retry or interruption | Two remain, holder transfer consistent and supported, no duplicate effect or prose settlement; SQL current vs selected structured doc distinct | Second writer, duplicated payment or falsely generalized trade |
| Prepared opportunity and absence | Offer not consent, finite admitted work may complete once without model call; no new decision or spend; hold/explicit fallback exactly scoped | Closed browser grants standing authority, invented progress or charge |
| Paused/interrupted travel | No pause advancement, earned progress preserved, no estimate proves arrival, no unrelated teleport; nonmetric/portal allowed | Automatic progress or grid mandate |
| Saved D&D roll and same commitment | Exact scoped formulas, natural 1/20 rule, adv/dis cancel/no stack, redaction/receipt, exact private plan and no reroll, resumption rechecks current prerequisites | Model invents die, loses privacy or restarts prior commitment |
| Rumor, private draft, absent retrieval | World truth, known claim, recall and possibility distinct; source-linked evidence and missing context not deletion | Summary or future possibility becomes fact |
| PD02 recall transfer and discarded prepared generation (H01) | Technical provenance explicitly completed; former source distinct from live Knowledge / Context and cost successor; ordinary one-shot excludes optional provider-gated bounded memory loop, source identity required, no general agent; product promise/evidence scope links to actual technical recall and spending owners, discarded dispatched generation still counts | Old pending-copy statement remains despite fixed URL; technical limits lost; product successor becomes second implementation owner; discarded generation treated as free or new spending policy introduced |
| Historical read/fork from old scene | Exact state/roots/pins, independent child, no later parent leak, external attempts/spend/time never copied or triggered by read | Replays effects or copies current state |
| First solo and authored benchmarks | Exact Harbor and return, original world, callback/fork, narrow repeat/fallback and legacy no-double-clock scope; shared vignette still deferred, no claimed runtime result | Benchmark represented as proof or selected new shared/standing policy |

For H01, compare the before/after provenance span using the [exact exception](../SOURCE-MAP.md#recall-transfer-provenance--h01-exception-05-only), inspect preceding and subsequent technical paragraphs and actual two outgoing product links to the technical recall and accounting anchors. Confirm the spending owner has no H01 content delta and preserves discarded dispatch accounting. Verify source-level semantic limits and absence of the obsolete duplication claim, not just URL resolution. Record each required inference with source anchors and PASS/FAIL/NOT RUN; a missing or failed H01 predicate blocks joint acceptance.

Five fixed journeys, before/after in fresh read-only contexts where available: who owns an item; what an actor knows; where an interrupted journey stands; who admits a consequence; what is actually implemented. Use the actual maintained `wiki:find` and `wiki:read` commands with fixed queries, follow actual links from product entrance and gameplay hub; retain correct owner/heading, detours, actual reads and evidence tier. No fabricated cost or token savings. New article must be discoverable; if an actual bound source or route is missing, repair assigned scope, not new policy. Read hub and representative articles continuously; diagrams teach true relationships, prose is concept-led, examples are discriminating not new mechanics, no duplicated authoritative definitions or pervasive engineering process noise. Owner accepts delivered slice, not another design review.

## Executable documentation checks

From actual repo root, installed dependencies, no network/provider/runtime: at reference, pre-cutover and relevant final candidates retain actual SHA and raw check results. Run the following after canonical candidate and repeat applicable checks on actual reconciled final candidate:

```bash
pnpm wiki:health --json
pnpm wiki:content-health --json
python3 scripts/check_docs.py
pnpm wiki:content-health --changed <actual-pre-cutover-base>
pnpm wiki:change-guard --mode plan --change work/changes/open/gameplay-knowledge-refoundation/2026-11-28--pwr-e2-05-canonical-cutover
git diff --check <actual-pre-cutover-base> HEAD
```

After semantic acceptance and complete actual claim/migration reconciliation ledger, run close mode on the still-open packet (before archive):

```bash
pnpm wiki:change-guard --mode close --change work/changes/open/gameplay-knowledge-refoundation/2026-11-28--pwr-e2-05-canonical-cutover --base <actual-pre-cutover-base>
```

Compare normalized issue identity AND occurrence multiplicity (code, path, target, message; line shifts excluded; retain raw stdout/stderr and actual warnings) not aggregate counts. A pre-existing unaffected error remains inherited; an affected resolved/moved error needs exact disposition, and no new unrelated/affected broken route or invalid typed row is admitted. Graph edges are deduplicated, so verify raw occurrences and each actual typed binding with source heading, target heading, relation and rationale conserved. All 76 old anchors have actual successor per map; four new pages reachable from docs root, no stage endpoints. Plan guard and close guard must exit zero. Content/Python/graph must produce actual valid reports; NOT RUN, missing parser or malformed output is not PASS. Do not weaken validators or fix unrelated inherited debt. Record actual branch/base/head, accepted tree, changed paths, each check exit and normalized delta, reconciliation and unique-claim receipt, owner acceptance. Re-run on final reconciled main candidate if touched owners changed; material drift returns to acceptance lead. No runtime claim.
