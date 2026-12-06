# HOR-LEG-01 | Retire obsolete gameplay tooling

**Standing:** Owner-commissioned compact standalone implementation Change, 2026-12-06. Integration `main`; Change branch `change/hor-leg-01-retire-gameplay-tools`; construction base `d2e64f579caf2ed30db7c9b09b980fc54affc7f9`. Planner observation `4ec0fbba965dd2d845fbad46b5a796de52ba4c62`. Owner approved the four-file retirement if source inspection established obsolescence. No other retirement commissioned.

## Outcome and authority

Remove the old gameplay CLI (demolished APIs), report (retired schema/Chamber) and repair tool (missing Story Engine imports), together with the report's exclusive test. No credible runnable recovery lane remains; Git retains exact historical source. Historical data custody was not inspected: no data, migrations, stored evidence or external resources may be modified. If a concrete active recovery or current consumer obligation is found, stop the affected scope. Keep useful diagnostic and repair principles with Administration/DUR/Story Play owners, not the old implementation. The current Wave V branch and DEV branch must not modify the affected files; actual refs are rechecked before construction/publication.

## Exact scope and proof

- Delete `scripts/repo-tools/story-play.mjs`, `story-session-report.mjs`, `story-session-report.test.mjs`, `plan-storyteller-saved-repair.mjs` (all under the same directory).
- Extend the existing `retired executable entrypoints stay absent` test in `scripts/repo-tools/root-command-surface.test.mjs` with those four filenames. Keep all existing forbidden command assertions, including `story:play` and `story:inspect`.
- No package manifests, dependencies, domain/runtime paths, migrations, CI, provider operations, database access, infrastructure or other owner edits. No parallel legacy replacement or new CLI.
- Local proof: exact deletion blob checks; current and incoming branch reference census; dedicated worktree guard; `node --test scripts/repo-tools/root-command-surface.test.mjs`; `git diff --check`; exact scoped diff. No native/runtime tests are assigned to a source-only removal.
- Stop on unexpected references, changed deletion targets, overlapping incoming edits, failed regression, or discovered recovery obligation. The local custodian uses the existing locked standalone Change integration, after one independent focused review of the exact source diff. No direct-main exception.

## Current receipt and reconciliation

Focused `node --test scripts/repo-tools/root-command-surface.test.mjs`: PASS (zero failures); source and reference checks PASS; diff whitespace check PASS. Independent review, integration and native/runtime proof NOT RUN.

Before integration, independently review exact source changes and the actual focused test output. Under the existing target join lock reconcile the Repository Health dossier's RH-LEG standing in place, archive this compact Change and record the actual commit/proof in the existing ledger/catalog. Do not copy stale source inventory into current instructions: retain revision-bound MONO inventory as evidence and notify its owner of the actual retirement. No change to DOM-E2-D3, Models, Usage, Agents, infrastructure, or current construction. The owner-approved source removal is not authority to delete data or activate runtime work.
