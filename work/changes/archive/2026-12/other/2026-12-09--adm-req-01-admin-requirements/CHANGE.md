# ADM-REQ-01 | Admin requirements consolidation

**State:** Done (2026-12-09). First pass `32e774fe9`; review 01 REVISE; owner lane-policy decision; corrected candidate `51c829b41`; focused independent confirmation **ACCEPTED** `51c829b41d9dda880b23bde3c5d007a19ac72fc0` (observed main `373a7b5cf`) subject to two mechanical closure corrections, applied at closure. Squash-joined to `main` at `dbd8b3ba5` ([archive ledger](../../README.md)). The High lane-binding and Medium ambiguous-lane items pass to ADM-02.
**Kind:** documentation.
**Approval and owner:** owner-authorized fast requirements pass under AEH-D02/D03 (2026-12-09); ChatGPT holds review authority. This Change promotes owner-accepted ADM-D01 E1/A meaning and the owner's 2026-12-09 lane-policy decision into their homes, and corrects stale Admin-specific statements. It ratifies nothing further.
**Integration:** `main`, from `19de59dea`, refreshed by merges to `53090524f` (includes the landed USG-REQ-01). Branch `change/adm-req-01-admin-requirements`.

## Outcome

A reader finds Admin's requirements in their permanent homes instead of reconstructing them from the E1 design and the archived A Change:

- the server requirement set, selected bounds and known limits in the [Admin package README](../../../../../../packages/domain/admin/README.md#requirements);
- the browser requirement set in the [Admin Web README](../../../../../../packages/web/admin/README.md#requirements);
- one current lane-policy meaning across the Admin product page, the Admin READMEs and the Administration design;
- current, not retired, Admin architecture on the shared pages that mention it.

Meaning that must stay intact: exact environment-bound grants and authorized self-designation; four independent actions; concealment; audit before disclosure or change, with denial privacy; audit is not financial success; fresh session and grant checks before disclosure, change admission and receipt release; the admitted-change cutoff; Usage-owned absolute allowance publication and replay; definite versus unconfirmed outcomes; no automatic retry or polling; local-only credential isolation; B1/B2/C intent retained.

## Decisions and review record

**Owner decision, 2026-12-09 (selected policy, relayed by ChatGPT):** one shared Usage account per player; independent scripted and live lane-owned monetary policies and expenditure accounting; scripted expenditure neither requires nor consumes real monetary allowance; both transports reuse the same Usage implementation; no cross-lane policy fallback or inherited authority; every allowance change affects exactly the intended policy; liabilities, historical attribution and command receipts survive; the Admin UI identifies the policy and transport administered; no general-purpose lane management interface. It resolves the candidate's "Potential contradiction" with the ratified E1-DRAFT wording at `0735bfaf93de1c2deb1f59bfa29b8c7d27f10acf`. The qualification obligations of source commits `cd86deb54` and `4fdc9a029` are not waived.

**Review 01 (ChatGPT, of `32e774fe9ae8acf98eb07b77788ee24a0752da35`): REVISE.**

| Finding                                                                        | Disposition                                                                                                                         |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| R01 Lane contradiction left open                                               | Settled meaning written per the owner decision above; the contradiction note removed                                                |
| R02 Session admission cutoff conflated with Usage's database-time grant checks | Split into two invariants in the Admin README                                                                                       |
| R03 Denial audit implied for every refusal                                     | Exact denial-audit invariant: Admin's own target refusals only; Usage-internal refusal recorded as a Low limit                      |
| R04 Aggregates beyond bigint versus the 100-character wire bound               | Separate Bounds row: exact or unavailable (requirement), 100 characters (policy)                                                    |
| R05 Remaining historical Admin contract links presented as current             | Security page request-flow, investigation and contract-dependency links now point to current owners; pinned links labelled history  |
| R06 Latency and capacity                                                       | Left unselected; bounded failure and measured evidence retained                                                                     |
| R07 (High, new) Allowance change does not bind the intended lane               | Recorded as High, joint Admin/Usage, source-derived and not native-reproduced; requirement marked `(not built)`. Not corrected here |

**Review 02 (ChatGPT, focused confirmation of `51c829b41`): ACCEPT**, subject to two mechanical closure corrections, both applied:

- Administration README: "No separate synthetic allowance" replaced by the selected meaning: each lane's policy is held by the same Usage implementation, not a separate accounting subsystem.
- E1-DRAFT §9 joint counterpart: both transports now each consult their own lane's effective account policy.

## Authority

- **Product:** [Admin product](../../../../../../docs/product/admin/README.md); [authority and governance](../../../../../../docs/product/admin/authority-and-governance.md) (local self-designation exception, unchanged).
- **Design:** [E1-DRAFT](../../../../../designs/open/administration/E1-DRAFT.md) §§4–9, owner-ratified at `0735bfaf9`, accepted 2026-12-08 ([archived A Change](../2026-12-08--adm-d01-a-local-control/CHANGE.md)); lane meaning per the owner decision above.
- **Technical:** [database exception](../../../../../../docs/technical/platform/database-infrastructure.md#ratified-db-d01-native-runtime-target), [spending](../../../../../../docs/technical/platform/spending-and-entitlements.md), [identities](../../../../../../docs/technical/platform/identities-and-access.md), [Usage lane policy](../../../../../../packages/commerce/usage/REQUIREMENTS.md#invariants); linked, not copied.
- **Source:** Admin packages, Admin API module and bootstrap, `apps/web/app/(control)`, Usage `account-administration.ts` and `db/queries.ts`, inspected at `19de59dea` and unchanged through `d873ce268`, for realization and gaps only.

## Planned impact | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Related documents/maps to inspect                                                                | Evidence/decision      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------- |
| Product   | changed: `docs/product/admin/README.md` first-release paragraph (lane-owned allowance, transport shown, scripted spends no real money); `docs/product/admin/authority-and-governance.md` Status line                                                                                                                                                                                                                                                                                                                                                                                                                                        | `commercial-and-trust.md` (allowance shared across stories, as landed by USG-REQ-01; consistent) | owner decision; source |
| Technical | changed: `docs/technical/platform/security-and-trust-boundaries.md` boundary rows, read-one-heading note, `#staff-grant-and-case`, non-grant bullet, contract-dependencies row, Evidence read note. Unchanged: `spending-and-entitlements.md` (lane-correct as landed by USG-REQ-01), database and identities owners                                                                                                                                                                                                                                                                                                                        | `topology.md` DO02 `admin-interface` (historical topology broader than Admin; reported)          | source inspection      |
| Code      | unchanged because no executable modification is in scope; negative: no source, test, schema, migration, grant, dependency or infrastructure file in the diff                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | package source maps                                                                              | `git diff --stat`      |
| Related   | changed: `packages/domain/admin/README.md` (CREATE `#requirements`; limits extended with the High and Medium items), `packages/web/admin/README.md` (CREATE `#requirements`, source map, known gaps), `packages/README.md` inventory rows and candidate status, `packages/foundation/db/README.md` Admin table entry, `work/designs/open/administration/README.md` standing, `work/designs/open/administration/E1-DRAFT.md` State line and lane sentences in §§1, 7, 8 (edited in place; ratified text at `0735bfaf9`); `packages/commerce/usage/REQUIREMENTS.md` setter bullet and `packages/commerce/usage/README.md#known-gaps` one item | Usage requirement set otherwise as landed by USG-REQ-01                                          | link check             |

## Claim map

| Before                                                                                                | After                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Admin requirements existed only in E1-DRAFT, SOURCE-MAP §1 and README prose                           | Package READMEs hold Purpose, Required behavior, Invariants, Bounds, Best effort and Not required                                                |
| Design and Admin product implied one allowance for scripted and paid execution, one lane per database | Lane-owned policies on one shared account; scripted spends no real allowance; the UI names policy and transport; stable policy identity required |
| "Logout does not cancel" read as covering grant expiry too                                            | Session cutoff and Usage's database-time grant checks stated separately                                                                          |
| Denial audit implied for every refusal                                                                | Exactly which refusals write a denial row                                                                                                        |
| Totals "unbounded" beside a 100-character schema                                                      | Exact-or-unavailable requirement and a 100-character policy                                                                                      |
| Security map described the retired evaluator, situation read and admin topology as current            | Local Control boundary; retired pages linked as history                                                                                          |
| Allowance lane binding unrecorded                                                                     | High limit with counterexample; requirement `(not built)`                                                                                        |
| Zero totals on ambiguous lanes unrecorded                                                             | Medium limit, same correction scope as the High                                                                                                  |

**Falsifying counterexample:** a reader who concludes that scripted and live play share one allowance; that Admin changes every lane's allowance or may silently change a different lane's; that a logout cancels an admitted change or that grant expiry after admission is never checked; that every refusal is audited; that an audit row proves a saved change; that Control has production access, revocation or step-up; or that the ambiguous-lane zero figures are correct, shows the Change failed.

## Coordination with USG-REQ-01

USG-REQ-01 landed on main (`a52862dd8`, recorded `3bed8f5a4`) during this pass and moved Usage requirements into `packages/commerce/usage/REQUIREMENTS.md`. After merging it, this Change repoints Admin links to the new Usage headings and makes two line-local edits to the Usage files: the setter bullet in `REQUIREMENTS.md#required-behavior` states the lane-binding guarantee as `(not built)`, and `README.md#known-gaps` records the High lane-binding item and the ambiguous-lane zero read, linking Admin limits. The spending page already states lane independence and is unchanged.

## Proof

Run on the closure candidate (main `53090524f` merged):

- `pnpm docs:links`: 11 warnings, all in files this Change does not touch and present on main (9 missing `Denis_stuff_dont_delete`, 2 runbook headings); none in changed files
- `pnpm docs:orphans`: PASS, 90 pages reachable, 0 orphaned
- `pnpm check:structure`: PASS against `origin/main` `53090524f`
- Prettier on changed files: PASS, except `E1-DRAFT.md`, which fails on main before this Change
- Semantic before/after review against E1-DRAFT §§4–7, SOURCE-MAP §1 and the owner decision; independent focused confirmation ACCEPT (review 02).
- Code tests: NOT RUN (no executable change).

## Reconciliation ledger

| Owner                                                    | Disposition                                                                      |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Admin package and Web READMEs                            | CREATE `#requirements`; limits carry R07 High and the Medium ambiguous-lane read |
| Usage `REQUIREMENTS.md`, `README.md#known-gaps`          | setter lane-binding guarantee `(not built)`; known gaps linked                   |
| Admin product and governance pages                       | lane-owned allowance; status corrected                                           |
| Security and trust boundaries                            | current owners; retired pages linked as history                                  |
| `packages/README.md`, `packages/foundation/db/README.md` | inventory and table entry current                                                |
| Administration design README and E1-DRAFT                | lane meaning edited in place; ratified text at `0735bfaf9`                       |
| `topology.md` DO02                                       | reported, unchanged (historical topology broader than Admin)                     |
| Change catalog                                           | archived; ledger row added at join                                               |

## Handoff

Closed. The High lane-binding correction and the ambiguous-lane read correction are executable scope of ADM-02, whose mechanism ChatGPT settled.
