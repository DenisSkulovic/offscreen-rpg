# ADM-REQ-01 | Admin requirements consolidation

**State:** Proposed, published for independent review. Not joined.
**Kind:** documentation.
**Approval and owner:** owner-authorized fast requirements pass under AEH-D02/D03 (2026-12-09); ChatGPT holds review authority. This Change promotes the owner-accepted ADM-D01 E1/A meaning into its package homes and corrects stale Admin-specific statements. It ratifies no new guarantee, policy or mechanism.
**Integration:** `main`, from `19de59dea`. Branch `change/adm-req-01-admin-requirements`.

## Outcome

A reader finds Admin's requirements in their permanent homes instead of reconstructing them from the E1 design and the archived A Change:

- the server requirement set, selected bounds and known limits in the [Admin package README](../../../../packages/domain/admin/README.md#requirements);
- the browser requirement set in the [Admin Web README](../../../../packages/web/admin/README.md#requirements);
- current, not retired, Admin architecture on the shared pages that mention it.

Meaning that must stay intact: exact environment-bound grants and authorized self-designation; four independent actions; concealment; audit before disclosure or change, with denial privacy; audit is not financial success; fresh session and grant checks before disclosure, change admission and receipt release; the admitted-change cutoff; Usage-owned absolute allowance publication and replay; definite versus unconfirmed outcomes; no automatic retry or polling; local-only credential isolation; B1/B2/C intent retained.

## Authority

- **Product:** [Admin product](../../../../docs/product/admin/README.md) (local Offscreen Control scope, unchanged); [authority and governance](../../../../docs/product/admin/authority-and-governance.md) (local self-designation exception, unchanged).
- **Design:** [E1-DRAFT](../../../designs/open/administration/E1-DRAFT.md) §§4–9, owner-ratified at `0735bfaf93de1c2deb1f59bfa29b8c7d27f10acf`, accepted 2026-12-08 ([archived A Change](../../archive/2026-12/other/2026-12-08--adm-d01-a-local-control/CHANGE.md), SOURCE-MAP §1, PROOF open findings).
- **Technical:** [database exception](../../../../docs/technical/platform/database-infrastructure.md#ratified-db-d01-native-runtime-target), [spending](../../../../docs/technical/platform/spending-and-entitlements.md), [identities](../../../../docs/technical/platform/identities-and-access.md), [Usage local account administration](../../../../packages/commerce/usage/README.md#local-account-administration); linked, not copied.
- **Source:** `packages/domain/admin`, `packages/web/admin`, Admin API module and bootstrap, `apps/web/app/(control)`, Usage `account-administration.ts` and `db/queries.ts` at `19de59dea`, inspected for realization and gaps only.

## Planned impact | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                                                                                              | Related documents/maps to inspect                                                                                                 | Evidence/decision                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Product   | changed: `docs/product/admin/authority-and-governance.md` Status line only (retired OBS06/07 Situation UI claim replaced by the built local release)                                                                                                                                                                                                                                                   | `docs/product/admin/README.md` already states the local release; unchanged                                                        | source: no situation read exists |
| Technical | changed: `docs/technical/platform/security-and-trust-boundaries.md` browser, API and staff rows, `#staff-grant-and-case`, one non-grant bullet, Evidence read note. Unchanged: spending, database and identities owners already state the Admin seams and are linked                                                                                                                                   | `docs/technical/platform/topology.md` DO02 `admin-interface` text (historical topology, broader than Admin; reported, not edited) | source inspection                |
| Code      | unchanged because no executable modification is in scope; negative: no source, test, schema, migration, grant, dependency or infrastructure file in the diff                                                                                                                                                                                                                                           | package source maps                                                                                                               | `git diff --stat`                |
| Related   | changed: `packages/domain/admin/README.md` (CREATE `#requirements`; limits extended), `packages/web/admin/README.md` (CREATE `#requirements`, source map, known gaps; former two sections MERGE into requirements), `packages/README.md` inventory rows and candidate status, `packages/foundation/db/README.md` Admin table entry, `work/designs/open/administration/README.md` one standing sentence | E1-DRAFT and archived A Change left as history                                                                                    | link check                       |

## Claim map

| Before                                                                                                            | After                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Admin requirements existed only in E1-DRAFT, SOURCE-MAP §1 and README prose                                       | Package READMEs hold Purpose, Required behavior, Invariants, Bounds, Best effort and Not required         |
| Admin Web README described outcomes as behavior notes                                                             | Same meaning stated as requirements, plus entry, honesty, money, session-fence and no-polling obligations |
| Security map described the retired capability evaluator, situation read and `/control` "players" slice as current | It describes the local Control boundary and calls the retired code historical                             |
| Authority page status cited the OBS06/07 Situation UI                                                             | It cites the local Control release; no production grant issuance                                          |
| Package inventory lacked both Admin workspaces; DB README named `@offscreen/admin/persistence`                    | Rows added; `@offscreen/admin/db`                                                                         |
| One shared allowance across transports (E1-DRAFT §1) vs per-lane policy (Usage checkpoint) left implicit          | Recorded as a Potential contradiction for the owner; neither meaning chosen                               |
| Zero-filled totals on ambiguous lanes not recorded                                                                | Medium limit with source path, visible consequence and test gap                                           |

**Falsifying counterexample:** a reader who concludes from the new text that Control has production staff access, revocation or step-up; that an audit row proves a saved change; that a logout cancels an admitted change; that the browser retries or rebases a change; that Admin sets every lane's allowance; or that the ambiguous-lane zero figures are correct, shows the Change failed.

## Proof

- `pnpm docs:check`; `pnpm check:structure`; semantic before/after review against E1-DRAFT §§4–7 and SOURCE-MAP §1; independent review by ChatGPT.
- Code tests: NOT RUN (no executable change).

## Handoff

Next: ChatGPT review of the published revision. No join until review. Owner decision on the shared-versus-per-lane allowance and the ambiguous-lane zero read is reported, not made here.
