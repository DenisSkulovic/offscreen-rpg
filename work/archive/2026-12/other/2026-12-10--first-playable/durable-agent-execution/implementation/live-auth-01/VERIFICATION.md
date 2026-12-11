# LIVE-AUTH-01 | Focused proof

Provider-free. Disposable PostgreSQL required for integration rows marked **integration**.

## Commands (candidate worktree)

| Command                                           | Result                                                                                                                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @offscreen/usage test`             | **PASS** — 87 tests (includes `live-permission.test.ts` digest, partial association, transport rules, opening match predicates).                                                                                |
| `pnpm --filter @offscreen/story-play test`        | **PASS** — 344 unit tests (includes `local-live-funding.test.ts`, `composeStoryPlayAuthority` mutual exclusion).                                                                                                |
| `node --test infra/development/config.test.mjs`   | **PASS** — live/scripted emit agree on `STORY_LIVE_AUTHORIZATION`; scripted refuses authorization file; live requires authorization.                                                                            |
| `pnpm --filter @offscreen/db test`                | **PASS** — migration journal validates through `0015_live_permission_association`.                                                                                                                              |
| `pnpm --filter @offscreen/usage test:integration` | **NOT RUN** in this receipt — local PostgreSQL fixture admin unavailable in agent environment; `live-permission.integration.ts` added for predicate + scripted forbidden-association checks when fixture is up. |

## Scenarios covered in unit proof

| Scenario                                        | Evidence                                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Historical scripted admission digests unchanged | `live-permission.test.ts` — digest omits association when absent.                                                          |
| Partial association refused                     | `admissionSchema` refine + `live-permission.test.ts`.                                                                      |
| Scripted association forbidden at T0            | `live-permission.integration.ts` **integration**; `openIn` deny reason `live_permission_association_forbidden`.            |
| Permission / transport / association predicates | `live-permission.test.ts`, `live-permission.ts` pure helpers.                                                              |
| Opening reuse requires cleared initialization   | `live-permission.integration.ts` **integration** — `live_permission_opening_unavailable` without prior init row.           |
| Fence blocks live lane admission                | `liveSpendingAuthorityReady()` false; `live-permission.integration.ts` asserts fence; `lane-transport` behavior unchanged. |
| API/Worker config agreement                     | `config.test.mjs` — shared `STORY_LIVE_AUTHORIZATION` on api/worker emit.                                                  |
| Synthetic vs live funding mutex                 | `local-live-funding.test.ts`.                                                                                              |

## Migration

- **Identity:** `0015_live_permission_association.sql` (`packages/foundation/db/migrations/`).
- **Journal tag:** `0015_live_permission_association`.

## Material contradictions

None observed against ratified LOCAL-LIVE-CANDIDATE §2 at implementation time. `live-admission.ts` temporary fence intentionally retained per commission; live lane T0 still receives `live_spending_authority_missing` until joint activation.
