# Repository health | every obligation that drifts has a trigger and a check

**State:** In progress

The owner asked for the audit on 2026-12-19 and paused feature development until the repository is clean. On 2026-12-19 the owner selected the whole epic and approved D1 to D5 as recommended ("commit and push and implement all your recommendations").

## Outcome

`main` is green by a stated definition, and a change cannot merge red. Work records, archive retention and the link between requirements and tests are each checked mechanically, so drift is reported when it happens instead of in the next audit. Local hooks run the affected checks before a commit and a push.

## Why

The 2026-12-19 audit at `e6c836bb8` ([evidence](evidence/)) found the rules mostly sound and mostly unenforced. Where agents ran the process deliberately (the Story Play baseline `ca7f6148d`, the requirement programmes), they followed it. Every obligation left to manual discipline had decayed:

- Code checks have not passed since at least 2026-12-08, and every merge in that window went in red ([CI state](evidence/ci-and-work-state.md)).
- All 156 archived folders are past their deletion date.
- Issue states, `(not built)` markers and the work catalog are stale.
- Nothing ties test titles to requirement IDs.

## Issues

| Issue                                                   | Outcome                                                                                                                                                                                 | Depends on                                    |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| [HEALTH-01](health-01-green-main/ISSUE.md)              | **Done** (`1b17bf743`, protection on). "Green" is defined as `main` CI passing at the merge commit; `main` is green; a red change cannot merge                                          | MONO-FIX-INV (format, lint, dependency rules) |
| [HEALTH-02](health-02-archive-retention/ISSUE.md)       | **Done** (`a401970ae`, prune `9eace9e55`). One archive retention rule; `pnpm work:prune` applies it and writes the ledger; nothing overdue remains                                      | none                                          |
| [HEALTH-03](health-03-work-record-check/ISSUE.md)       | **Done.** `pnpm check:work` refuses inconsistent work records and a stale STATUS; today's drift reconciled                                                                              | none                                          |
| [HEALTH-04](health-04-requirement-trace-check/ISSUE.md) | **Done.** `pnpm check:trace` refuses broken requirement-test links and any new trace finding; 120 existing findings reported to the units                                               | HEALTH-01                                     |
| [HEALTH-06](health-06-fast-checks/ISSUE.md)             | **Done** (`bb6e8a67c`). One task cache for agents, hooks and merge; CI cached and in parallel (under 3 min warm); clean builds; local hooks                                             | HEALTH-01                                     |
| [HEALTH-07](health-07-real-time-checks/ISSUE.md)        | **Done** (`9f0267a1b`). Real time weighed in every check; atomic while building, affected at handoff, CI runs only reached jobs (docs-only 55 s)                                        | HEALTH-06                                     |
| [HEALTH-08](health-08-coverage-floors/ISSUE.md)         | Coverage floors per unit kind (D4); `pnpm coverage` reports the 9 units below them. Open: CI admission and protecting the floors, in [HEALTH-10](health-10-coverage-admission/ISSUE.md) | HEALTH-06                                     |
| [HEALTH-09](health-09-structure-outside-src/ISSUE.md)   | Structure rules for `tools/`, `scripts/`, `infra/**/*.mjs`; cognitive complexity 15; duplication (D5). Existing findings reported, new ones refused                                     | HEALTH-06                                     |
| [HEALTH-10](health-10-coverage-admission/ISSUE.md)      | Coverage comes from the ordinary test run; CI refuses a drop against `main`'s numbers; existing gaps reported                                                                           | HEALTH-08                                     |
| [HEALTH-11](health-11-temporal-port-flake/ISSUE.md)     | **Done.** The launcher test's port helper no longer reissues a port, so the Temporal setup test stops colliding with Redis's                                                            | HEALTH-09                                     |
| [HEALTH-14](health-14-review-change-fixture/ISSUE.md)   | **Done.** The change-review test builds a temporary Git repository and runs in the package's unit pass                                                                                  | HEALTH-09                                     |
| [HEALTH-13](health-13-hook-fresh-worktree/ISSUE.md)     | **Done.** Pre-commit builds what the staged change affects before type-aware lint, so a fresh worktree can commit                                                                       | HEALTH-09                                     |
| [HEALTH-12](health-12-tooling-structure-debt/ISSUE.md)  | **Done.** `tools/` and `scripts/` meet the structure rules (108 findings to 3, all in the protected gate script), with characterization tests for the stack scripts                     | HEALTH-09                                     |
| [HEALTH-15](health-15-kind-manager-tests/ISSUE.md)      | **Done.** The Kind manager and release tests run in `release:check`, and the stale foreign-context test is corrected                                                                    | HEALTH-14                                     |
| [HEALTH-17](health-17-gate-structure/ISSUE.md)          | **Done.** The structure gate script has no nested ternary; its max-lines finding stays because the gate runs as one file over stdin                                                     | HEALTH-15                                     |

Order: 06 first, because every landing now waits for CI (owner, 2026-12-19); done. Next 03 and 04. HEALTH-05 (local hooks) was absorbed into 06, which builds the hooks on the shared cache.

## Routed elsewhere, not duplicated here

| Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Owner                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Format, lint and dependency-rule failures on `main`                                                                                                                                                                                                                                                                                                                                                                                                                                     | [MONO-FIX-INV](../strict-enforcement/mono-fix-inventory/ISSUE.md) (selected)                                                                                                               |
| One task set (`build`, `typecheck`, `test`, `lint`) per workspace, enforced                                                                                                                                                                                                                                                                                                                                                                                                             | MONO-06 in [strict enforcement](../strict-enforcement/EPIC.md). HEALTH-01 adds the two missing `test` scripts because they block green.                                                    |
| `eslint-suppressions.json` (112 violations) and `knip-inherited.json` (30 workspaces)                                                                                                                                                                                                                                                                                                                                                                                                   | MONO-07                                                                                                                                                                                    |
| Integration tests, left by TEST-01 (2026-12-24): `test-kinds.check.ts` does not read a unit's `vitest.config.ts`, so an overridden `include` goes unseen; DC-81 makes its decoder busy by real load; the duplicate-start case of SP-215 passes without the "already sending" guard, which only the deadline case proves; WRK-5, 7 and 11 are proven by demonstration only                                                                                                               | One small issue for the check; the rest when their unit is next changed. Every TypeScript test runs on Vitest.                                                                             |
| Per-unit requirement defects: old-generation sets numbered only on their surface (admin, stories, storyteller, content-packages); mismatched `(not built)` markers; untraced tests in Models, Document Collections and the e2e suite; a placeholder set for `tools/storyteller-publish`                                                                                                                                                                                                 | One conformance issue per unit in [component requirements](../component-requirements/EPIC.md). The unit reports in [evidence](evidence/) list the work.                                    |
| The monitor's report (left by TEST-02, 2026-12-24): `infra/monitoring/report.py` reads `resultCode` and `phaseId`, but `operation-event.ts` writes `result`, gives a whole operation no phase ID and ends a failed one with a `failure` event the report ignores. So a report shows no results, and a failed operation looks unfinished. No entry point reads the branch, although [Git lifecycle](../../../.agents/rules/git-lifecycle.md) says the monitor takes the issue ID from it | [Infrastructure requirements](../component-requirements/EPIC.md)                                                                                                                           |
| Old infrastructure installers, and `NOT_BUILT` tests with no markers in the platform sets                                                                                                                                                                                                                                                                                                                                                                                               | [INFRA-REQ-01](../component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md). Most old installers are still the only working path ([standing](evidence/infra-standing.md)). |
| The Story Play renewal's stale records, worktrees and the 8 stale `(not built)` markers in Story Play Web                                                                                                                                                                                                                                                                                                                                                                               | [SPR-E1](../story-play-renewal/implementation/EPIC.md) closure; HEALTH-03 reports them                                                                                                     |

## Owner decisions (approved as recommended, 2026-12-19)

- **D1 Merge gate (HEALTH-01).** Turn on branch protection on `main` requiring Code, Documentation and Structure checks. Recommended. Without it, "green" stays a convention.
- **D2 Retention (HEALTH-02).** Choose one rule. **Recommended:** keep the automatic two-day deletion (owner decision 2026-12-10) and delete the contradicting owner-gated review in `REPOSITORY-STRUCTURE.md`. The deletion of the 156 overdue folders is then authorized by that rule.
- **D3 STATUS and session minutes (HEALTH-03).** Either a freshness check, or delete the obligation. **Recommended:** STATUS becomes a short page that `check:work` keeps from going stale; session minutes are written only on an unfinished hand-off.
- **D4 Coverage floors (not yet an issue).** This reverses [MONO-17](../strict-enforcement/mono-17-coverage-run/ISSUE.md) "no threshold". **Recommended:** line and branch floors per unit kind, enforced by c8 `check-coverage` and Vitest `coverage.thresholds`. Generated files, declarations, barrels and pure configuration or content are excluded, and each unit's gate switches on when the unit meets its floor:

  | Unit kind               | Lines | Branches |
  | ----------------------- | ----- | -------- |
  | foundation and commerce | 90%   | 85%      |
  | domain, platform and ai | 85%   | 75%      |
  | web logic               | 80%   | 70%      |
  | apps and tools          | 70%   | 60%      |

  Approval makes this a requirements change to the [engineering environment](../../../docs/system/engineering-environment.md). It becomes an issue in strict enforcement.

- **D5 Structure rules outside `src` (not yet an issue).** Extend the structure rules to `tools/`, `scripts/` and `infra/**/*.mjs`, and add cognitive complexity (`sonarjs/cognitive-complexity` 15) and duplication detection. **Recommended,** as a strict enforcement issue.

## Acceptance

- `main` CI passes at the epic's last merge.
- Each check shows one passing case and one refused case.
- Re-running the audit counts in [CI and work state](evidence/ci-and-work-state.md) finds no overdue archive folder, no stale record state and no broken requirement-test link.
