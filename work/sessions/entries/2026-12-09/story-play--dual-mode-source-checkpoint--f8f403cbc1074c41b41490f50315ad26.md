# Story Play dual execution-mode correction | nonfinal source checkpoint

2026-12-09. Owner authorized integration of the entire correction into main as a nonfinal source checkpoint. Source `d2b558976566e9b22b777b5bff9757dba9febc3a` on `change/story-play-dual-execution-mode-correction` (branch and evidence preserved). Main moved from the observed `53127279` to `bd15b053c`, then `ffce81fac1159e378eda25cfbbee3ab2bc9653ad` during the join; both refreshes were ordinary merges without conflicts, preserving the Usage reconciliation, `generate-step` and lint-isolation changes.

Decision state: **Owner direction** to integrate. This is source integration, not final acceptance, qualification or operational activation. No paid calls, primary-database migration, allowance change or live activation.

Merged-tree evidence (own disposable PostgreSQL 18):

- Structure gate, target copy: PASS against `ffce81fac` (and `bd15b053c`).
- Migration journal: 19 entries, contiguous idx 0-18, every tag has its SQL; 0017/0018 and snapshots follow main's 0016, no collision.
- Dependency-ordered build of story-play, api and worker: PASS (on the `bd15b053c` merge; the later main delta is tooling only).
- Native: live-sponsorship-only-launch 8, command-admission 27, launch-admission 23, step-custody 18, Usage scripted-lane-provision 10, custody 14, live-bootstrap 2 PASS. API unit 124, infra live-funding 8 PASS.
- Story Play unit: 408 pass, **5 FAIL** in `test/unit/usage-binding.test.ts`. The fake transaction lacks `selectDistinctOn`, which Usage `retiredStoryPolicyRules` calls. Fixture gap only (same paths pass natively); a stale Usage `dist` hid it on the branch. Left open, not weakened.

Open obligations:

- Whether live launch supports hold (`live_opening_policy_required`).
- Whether the lane-wide single-live-operation restriction (`lane_active_operation`, OD-W6-10) becomes narrower concurrency control.
- Combined-mode Story Play native witness.
- Durable Temporal and browser qualification (NOT RUN; no Temporal CLI).
- Remaining simplification and size-budget exceedances (`resolveSelection`, `admitOpeningInTransaction`, `live-funding.mjs`).
- OBS-06 witness reconciliation by its owner.
- Installed migration-history verification and safe operational cutover.
- Repair the five `usage-binding` unit fixtures.

Next handoff: do not start R5c without a new assignment.
