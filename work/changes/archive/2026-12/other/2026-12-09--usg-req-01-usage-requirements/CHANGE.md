# USG-REQ-01 | Usage requirement set

**State:** Done (2026-12-09). Review 01 of `dc706c8a9` returned F01–F06; review 02 ACCEPTED `f1bff1cb3` with two editorial corrections, applied ([review record](REVIEW.md)). Joined to main by squash under the main join lock; the landed SHA is recorded in the [archive ledger](../../README.md).
**Kind:** documentation.
**Approval and owner:** commissioned 2026-12-09 by the owner through the coordinating ChatGPT session as a requirements-first consolidation under AEH-D02/D03. On 2026-12-09 the owner ratified the target concurrency, failure-isolation and qualification requirements ([record](../../../../../designs/open/usage/OWNER-ACCEPTANCE.md#target-requirements-2026-12-09)). Executor: Claude Code (Sonnet), branch `change/usage-requirements-consolidation`, base `main` `19de59dea`.
**Planner admission:** compact direct work; this file alone. Pre-join review: coordinator's final focused review.

> **Current-source map:** [Usage README](../../../../../../packages/commerce/usage/README.md), inspected at `19de59dea` on 2026-12-09.
> **Primary governing heading:** [Usage requirements](../../../../../../packages/commerce/usage/REQUIREMENTS.md); cross-package: [spending contract](../../../../../../docs/technical/platform/spending-and-entitlements.md).
> **Known trap:** promoting the E2 candidate's mechanism (derived totals, payer slots, incident classes, new tables) as the way to meet the ratified concurrency requirement. Only the requirements are ratified.
> **Scope/permission:** documentation only. No product code, schema, migration, grant or operational change.

## Outcome and motivation

A reader can find Usage's own required behavior, invariants and bounds in one requirement set; the spending contract keeps only cross-package obligations; the package README is an accurate source map. After this Change a reader should infer correctly that:

- bounded concurrent funded execution with narrowest-scope failure isolation is required but not built, and the E1 single-flight restrictions still bind;
- the qualification envelope is a set of objectives, not limits or live-concurrency permission;
- the sponsored allowance is nonrenewing, platform ceilings are separate, and renewable customer usage is future and unselected;
- story-budget and mission-permission machinery is compatibility to retire safely, not a capability.

Existing meaning that must stay intact: exact accounting, unknown is never zero, conservative outstanding liability, authenticated evidence, exclusive effect custody, append-only history, incident-specific acknowledgement, the lane resume fence, and every held gate (C01, H01, H02, DBF-H03/G2, G03, G04).

## Authority and baseline

- **Product:** [play and decisions](../../../../../../docs/product/experience/play-and-decisions.md#denied-waiting-error-lost-connection-and-a-stale-offer); [commercial and trust](../../../../../../docs/product/admin/commercial-and-trust.md). Owner decision 2026-12-07: the allowance is shared by the account.
- **Technical:** spending contract; USG-D01 E1 (ratified 2026-12-04); owner target requirements (2026-12-09).
- **Evidence / source:** `packages/commerce/usage` at `19de59dea`; no source behavior changed.
- **Integration:** main, after review. The branch merged `main` `444f66b69` (no conflicts, no rebase); the Stories requirements stream's edit of `play-and-decisions.md` (Narrative-only campaign E1 recovery) is preserved and consistent with Usage's new-task rule.
- **Not ratified here:** the E2 mechanism; renewal periods, subscription terms and concrete allowance policies; the concrete recovery operations for `amount_conflict` and incompatible-custody holds, which belong to the successor design. Requirements state only that protected recovery exists where conclusive evidence permits it.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                                 | Related documents/maps to inspect                                                                                                                     | Evidence/decision                                                                      |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Product   | changed: `docs/product/experience/play-and-decisions.md#denied-waiting-error-lost-connection-and-a-stale-offer` adds the Usage unavailable state; `docs/product/admin/commercial-and-trust.md` states the account owns the allowance                                                                                                      | `work/designs/backlog/usage-exhaustion-continuation/README.md` (unchanged; still deferred)                                                            | owner decision 2026-12-07; negative: no waiting-for-usage behavior promised as current |
| Technical | CREATE `packages/commerce/usage/REQUIREMENTS.md`; changed: `docs/technical/platform/spending-and-entitlements.md#selected-provider-expense-custody`, `#window-accounting-and-admission`, `#hold-and-recovery-semantics` reduced to cross-package obligations, `#selected-authority-and-dispatch-boundary` commit-unknown status corrected | `packages/commerce/entitlements/CONTRACT.md`, `docs/technical/platform/inference.md` (unchanged)                                                      | owner ratification 2026-12-09; source inspection                                       |
| Code      | unchanged because no executable modification is authorized; negative: no statement claims concurrency, failure isolation or conflict recovery is built                                                                                                                                                                                    | `packages/commerce/usage/README.md`                                                                                                                   | inspected no-code diff                                                                 |
| Related   | changed: `packages/commerce/usage/README.md`, `packages/commerce/README.md`, `packages/domain/admin/README.md`, `work/designs/open/administration/README.md` (link to removed heading), `work/designs/open/usage/README.md`, `work/designs/open/usage/OWNER-ACCEPTANCE.md` (ratification record)                                          | inbound anchors of the spending contract (`distinct-authorities`, `selected-authority-and-dispatch-boundary`, `window-accounting-and-admission` kept) | `docs:links`, `docs:orphans`                                                           |

## Replaced code and footprint

Replaces nothing executable.

| Lines                               | Expected added | Expected removed | Actual added | Actual removed |
| ----------------------------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code and config             | 0              | 0                | 0            | 0              |
| Tests                               | 0              | 0                | 0            | 0              |
| Documentation (docs / work records) | ~250           | ~60              | 236 / 144    | 52 / 13        |

Growth is the new requirement set and this record with its review; Usage-local text moved out of the spending contract and the README, not copied.

## Acceptance and assigned proof

- **Normal:** a fresh reader answers from REQUIREMENTS and the README alone: what Usage must do, what is not built, which restrictions bind now, and the qualification objectives.
- **Negative:** the revision must not let a reader infer that (a) E2's mechanism is selected, (b) the envelope permits 100 concurrent live provider operations, (c) a sponsored allowance resets, (d) story budgets or mission permissions are capabilities to keep, (e) an unresolved hold may be released without conclusive evidence, (f) metering completeness implies financial settlement or the reverse, (g) the PostgreSQL architecture or advisory lock is a target requirement, or (h) settlement alone makes retired persisted fields removable.
- **Verification:** prettier, `docs:links`, `docs:orphans`, `check:structure`; coordinator review.
- **Human decision gate:** none open; the concrete correction operation and renewal periods belong to later designs.

## Handoff and next action

- Done. No product code, simplification construction, paid call or experiment is commissioned by this acceptance.
- Successor: the concurrency and failure-isolation target design (USG-D01 E2 or its replacement) must meet REQUIREMENTS and the envelope; no automatic selection.

## Reconciliation ledger

| Affected selected claim/heading                                         | Authority           | Target delta                                                                                                  | Source delta & inspected SHA                     | Status/evidence tier | Negative proof                                          | Map/link update                                                   |
| ----------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| `packages/commerce/usage/REQUIREMENTS.md`                               | technical (package) | changed: created; holds Usage-local behavior, invariants, bounds, ratified targets marked `(not built)`       | no source behavior changed; source @ `19de59dea` | reviewed (author)    | (a)–(e) above checked against text                      | linked from README first line, spending contract, commerce README |
| `spending-and-entitlements.md#selected-provider-expense-custody`        | technical           | changed: cross-package obligations only; concurrency bullet states ratified target and binding E1 restriction | doc @ `19de59dea`                                | reviewed             | no local arithmetic or admin detail remains duplicated  | anchor not linked elsewhere                                       |
| `spending-and-entitlements.md#window-accounting-and-admission`          | technical           | changed: quote, composition and role obligations kept; arithmetic moved to REQUIREMENTS invariants            | doc @ `19de59dea`                                | reviewed             | every removed statement found in REQUIREMENTS or README | 4 inbound links still resolve                                     |
| `spending-and-entitlements.md#hold-and-recovery-semantics`              | technical           | changed: summary plus link; detailed rules in REQUIREMENTS                                                    | doc @ `19de59dea`                                | reviewed             | no hold release without conclusive evidence             | none                                                              |
| `spending-and-entitlements.md#selected-authority-and-dispatch-boundary` | technical           | changed: commit-unknown marked implemented (`src/composition/finance.ts`)                                     | source @ `19de59dea`                             | source-observed      | other wording unchanged                                 | 6 inbound links resolve                                           |
| `play-and-decisions.md` Usage unavailable state                         | product             | changed: account-shared, no reset claim, continuation deferred                                                | none                                             | reviewed             | no current waiting-for-usage promise                    | none                                                              |
| `commercial-and-trust.md` core separation                               | product             | changed: one sentence, the account owns the allowance                                                         | none                                             | reviewed             | story is never an allowance                             | none                                                              |
| Usage README                                                            | source map          | changed: exports, consumers, known gaps; questions resolved by the ratification                               | source @ `19de59dea`                             | source-observed      | no gap stated as fixed                                  | two inbound links retargeted to `#known-gaps`                     |
| `work/designs/open/usage/OWNER-ACCEPTANCE.md`, `README.md`              | decision record     | changed: ratification recorded; E2 mechanism explicitly not ratified                                          | none                                             | reviewed             | candidate standing unchanged                            | none                                                              |
| `inference.md` status line ("Usage package … retired")                  | technical (Models)  | unchanged: Models owner; refers to the pre-E1 package; proposed clarification reported to coordinator         | none                                             | reviewed             | —                                                       | none                                                              |
| `usage-exhaustion-continuation/README.md`                               | design backlog      | unchanged: already deferred and distinguishes nonrenewing caps                                                | none                                             | reviewed             | —                                                       | linked from REQUIREMENTS                                          |
