# MONO-D01-07 | Task queue

- **Base:** `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`. Recheck the target, the selected branch (G-ISO) and `module-graph.mjs` for new restricted-subpath entries before T01. The §6.3 lines and the four script keys at `package.json` 35-38 already match this base.
- **State:** T01/T02 and initial T03/T05 complete, earlier parity source visible on main `7c896c717`. MONO-08 is integrated; the Wave VI visibility checkpoint is also on main. Finish T03 carry, prepare T04/T06 on an isolated candidate, refresh T05. Fetch refs, inspect clean worktree custody, and preserve existing local MONO-07 commits; do not cherry-pick or repeat changes already on main. Reconcile only actual overlapping edits. No retirement join before T05 release.
- **Contract:** [CHANGE](CHANGE.md); ledger and anchors in [SOURCE-MAP](SOURCE-MAP.md).
- **Order:** reuse T01/T02; finish T03; prepare T04/T06 on the isolated Change branch; T05 verifies consumer release before T06 joins. A disposable candidate composition with Wave VI may prove replacement enforcement before that release; no legacy removal on either integration target before release. No main checkpoint for MONO-07 is authorized here.

**Common rules:** linked Change worktree; no dependency or lock change; do not edit other Changes' packets; instructions are rewritten in place, never annotated; proof IDs refer to [PROOF](PROOF.md); stop when an anchor differs.

## T01 | Parity ledger audit | DONE (reuse persisted evidence)
DEPTH=PATCH (no writes)

**Requires:** D01-06 joined; the G-ISO result recorded in CHANGE.

**Steps:**
1. For every ledger row, locate the existing fixture (file and test name) in `dependency-rules.test.mjs` or `module-graph.test.mjs` and record whether it asserts rule name and resolved path against the production config; list rows with no fixture.
2. For `drop` rows re-verify the justification in current source (`git ls-files` shows the retired package absent; `retired-identity` lists its name where the ledger says so).
3. Walk the constants named in SOURCE-MAP and assign each name to carried, retired-by-name or dropped-with-evidence.
4. Confirm the selected branch from CHANGE; if it still says "not yet determined", stop.

**Stop:** branch undetermined; a drop justification fails; a rule carrying a row is not at its intended severity.

**Receipt:** the ledger with fixture references and gaps.

## T02 | Complete the fixtures | DONE (reuse persisted evidence)
DEPTH=PATCH

**Requires:** T01.

**May write:** `scripts/repo-tools/dependency-rules.test.mjs`, `scripts/repo-tools/dependency-rules-fixtures/**`, `.dependency-cruiser.cjs` (only a rule gap that T01 proves; no severity change).

**Steps:** add the missing positive and negative fixtures from the T01 gap list in the D01-05 harness; reuse the existing `module-graph.test.mjs` cases as the source of negative scenarios (port the scenario, not the engine). Include the type-only-cycle `drop` check and every `RETIRED_DB_EXPORT_SUBPATHS` name.

**Test:** `pnpm lint:deps:test`.

**Negative:** control run per added negative (delete the rule from the config copy; the fixture fails).

**Stop:** a row cannot be expressed by a native rule (record it; the row stays open and retirement is blocked).

**Receipt:** updated ledger; test output.

## T03 | Restricted-subpath and constants carry | PARTIAL (current carry outstanding)
DEPTH=PATCH

**Requires:** T02.

**May write:** `.dependency-cruiser.cjs`, `scripts/repo-tools/dependency-rules.test.mjs`, fixtures.

**Steps:**
1. Reuse the published T01/T02 receipt in PROOF P1: DL-G is already closed with the standard test/stories exclusion, WD-G and SP-G remain pinned expected gaps, not general legacy workflow/schema closure guarantees. Preserve Wave VI's separately owned domain/schema/workflow verification. The existing split `no-unresolvable` rule is already `error` for `^@offscreen/` and `warn` for other specifiers; do not undo it or add a redundant DB-specific unresolved rule. Preserve the existing entitlements leaf assertion and retired subpath fixtures; if current source invalidates their premise, stop with exact evidence.
2. Add the Usage composition `error` rule `usage-composition-importers` in the existing restricted-subpath section: `from.pathNot` = `^packages/(domain/story-play|commerce/usage)/`; `to.path` = `^packages/commerce/usage/dist/src/composition/index\.js$` (escape the backslash in the JS string). Match resolved paths, not a substring or package family. Main `7c896c717` contains the exact manifest export and legacy `RESTRICTED_SUBPATH_IMPORTERS` entry. Both Story Play and Usage itself are permitted; unrelated domain package and host are refused, including their tests. Use the existing T07/built fixture harness; assert actual resolved dependency edges for positives, exact rule/from/to for negatives, and remove-rule negative controls. Wave VI owns complementary literal/type-only ESLint restrictions, including the two-package exemption and `observeAttempt` restriction; do not write its ESLint file here.
3. Extend the existing `testing-subpath-test-only` `error` rule's resolved target pattern from object-storage alone to `^packages/foundation/(object-storage|temporal-payloads)/dist/testing\.js$` (JS escaping as above). Keep `TEST_FILES` semantics and original object-storage cases. Add Temporal root-positive, test-positive and production-negative cases with exact resolved path, and remove-rule control. Both exports are now on main. No package manifest edits.
4. Preserve manifest-only DB parity in existing `dependency-rules.test.mjs`: use a small test-local assertion on `packages/foundation/db/package.json` checking all four dependency fields (`dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`); no `@offscreen/*` declaration except `@offscreen/config` in `devDependencies`. Assert public export keys exactly `.` and `./migrate`. Exercise the real manifest and mutated manifest-only negatives for every field, including config in the wrong field, an extra export alias pointing to an allowed target, and missing expected export. No new runtime checker/script, no DB manifest change. Preserve hard refusal for forbidden DB subpath imports through the current split `no-unresolvable` and existing `db-subpaths` rules; reuse existing DS and RI fixtures and confirm hard severity for unresolved workspace subpaths. Do not duplicate or globally raise rules.
5. Re-grep incumbent and current restriction tables against the published ledger; any further live missing guarantee is a stop with exact evidence, not permission to redesign.

**Test:** `pnpm lint:deps:test`; `pnpm lint:deps` exit 0.

**Stop condition (design §6.6):** a live restriction on main or the coordinated incoming Wave VI branch is missing equivalent enforcement; a fixture does not establish its actual resolved edge or refusal; any remaining live parity gap cannot be closed within these decided edits.

**Receipt:** entry-by-entry table.

## T04 | Instructions to current state | READY on isolated candidate after T03
DEPTH=PATCH (DOCUMENT)

**Requires:** T03.

**May write:** `.agents/rules/architecture-boundaries.md` (L12, L111, L136), `REPOSITORY-STRUCTURE.md` (L116, L123), `.agents/rules/code-quality.md` (L152), `docs/technical/platform/verification-programmes.md` (L100), `scripts/repo-tools/README.md` (L3, L29, L31), `ENGINEERING.md` (the module-graph sentence only).

**Steps:** rewrite the owning sentences to the post-retirement truth, using the branch in CHANGE.
- L12: name the actual laws jointly enforced by `lint:deps`, `lint:deps:test` and applicable ESLint/owner-specific proofs (apps to packages one way, no import of apps or tools, browser/server isolation and safe schema entrypoints, web peer isolation, direct workflow graph checks plus bundler/replay authority, DB leaf and manifest/export contracts, cycles and retired names), state that `packages/README` family directories are navigation and no family matrix is encoded, and (Branch B) that the undeclared-workspace-import check is retained narrowly until native isolation passes its fixtures.
- L111: replace the stale activation bullet with the current web-family fact and the rule that applies; do not describe prior states.
- L136, `code-quality.md` L152, `REPOSITORY-STRUCTURE.md`: `pnpm lint:deps` and its real exit semantics (prior `pnpm build`; native error status can wrap modulo 256, residual failures are nonzero; CI also runs the separate direct native JSON error gate; `lint:deps:test` carries manifest-only contracts and both fixture suites).
- `verification-programmes.md` L100: remove the obsolete `module-graph` false positive and unresolved-relative warning clause only.
- `scripts/repo-tools/README.md`: rewrite L3 to the tools that remain; delete the AC08 and AC-M01 receipts.

**Test:** P4 greps; `python scripts/check_docs.py` if available.

**Negative:** a grep hit for `repo:module-graph` outside the allowed list (below) fails the card.

**Stop:** a sentence would need a second description of current behavior (rewrite the single owner instead).

**Receipt:** diff; grep output.

## T05 | Custodian hand-off and join condition | INITIAL CENSUS DONE, RELEASE HELD
DEPTH=PATCH (no writes outside the receipt)

**Requires:** T03 for final release; census and coordination may proceed independently.

**Steps:**
1. Re-run the census of open packets that name `repo:module-graph` or `module-graph.mjs` as required proof (`git grep -n -E 'module-graph|repo:module-graph' -- work/changes/open`), excluding this group.
2. Give each custodian the replacement wording: "`pnpm build`, `pnpm lint:deps` and `pnpm lint:deps:test`, plus applicable ESLint and domain/workflow-specific verification; preserve the stronger existing guarantee". Wave VI owns its packet updates and ESLint convergence; MONO owns the native Usage/Temporal restriction carry and residual checks. Reuse their acknowledged handoff; report new scope only if concrete.
3. Join condition: every commissioned actual consumer is closed or migrated by its custodian, and Wave VI owner explicitly releases the incumbent based on actual replacement enforcement, not packet wording alone. Candidate proof may be shared or composed in a disposable local worktree before release without mutating either integration target. An uncommissioned owner records the replacement proof for first dispatch. No other Change's packet edits here; do not delete the incumbent on either target while release is pending.

**Stop for retirement join:** a commissioned Change still depends on the incumbent, or actual replacement enforcement / explicit consumer release is missing. This does not block isolated candidate preparation.

**Receipt:** the census with custodian and status.

## T06 | Retirement | READY to prepare after T03, JOIN HELD until T05 release
DEPTH=PATCH

**Requires:** T03 and T04 for isolated candidate preparation; T05 satisfied before any retirement join or exposure to other commissioned consumers.

**May write (Branch A):** delete `scripts/repo-tools/{module-graph.mjs,module-graph-core.mjs,module-graph.test.mjs,host-domain-imports.mjs,host-domain-imports.test.mjs}`; root `package.json` (`scripts`); `scripts/repo-tools/root-command-surface.test.mjs` (`FORBIDDEN_ROOT_KEYS`).

**May write (Branch B, additionally):** reduce `scripts/repo-tools/module-graph.mjs`, `module-graph-core.mjs` and `module-graph.test.mjs` as described in CHANGE (keep the reduced files, do not delete); root `lint:deps` and `lint:deps:test` values; `.github/workflows/code.yml` (only the Dependency rule error gate); existing archived MONO-08 PROOF.md formatting and CI-status records, under MONO custody.

**Steps:**
1. Branch A: delete the five files; remove the four root scripts; add `repo:module-graph`, `repo:module-graph:test`, `repo:host-domain-imports`, `repo:host-domain-imports:test` to `FORBIDDEN_ROOT_KEYS`.
2. Branch B: delete `host-domain-imports.mjs` and its test; reduce `module-graph-core.mjs` to the strongly-connected-component and runtime-edge logic the cycle checks need (delete the rest, or inline it into `module-graph.mjs` if that is smaller); reduce `module-graph.mjs` to the undeclared check, `package-dependency-cycle`, `package-source-cycle`, the retired-contracts manifest denial and fail-closed manifest reading, with `stripComments` moved in; reduce its test to those checks; set `lint:deps` to `depcruise … && node scripts/repo-tools/module-graph.mjs` and `lint:deps:test` to run both test files; remove the four old aliases and forbid them.
3. Replace only the old `pnpm -s lint:deps --output-type json > depcruise.json` invocation in the CI Dependency rule error gate with the following direct native command, preserving the existing step condition and `jq` guard:

   ```bash
   pnpm exec depcruise "apps/*/{app,src,test}" "packages/*/*/{src,test}" "tools/{api-integration,db-migrations}/{src,test,scripts}" "tools/verification/{runner,resources,suites}" --config .dependency-cruiser.cjs --output-type json > depcruise.json
   jq -e '.summary.error == 0' depcruise.json
   ```

   Exact globs must match the ordinary `lint:deps` native prefix; do not forward JSON options to the compound command, introduce a wrapper or hide native/residual failures. Verify actual JSON reporter and jq outcomes for zero errors, one error, 256 errors, and analyzer failure (disposable native fixture, reuse MONO-05's existing reporter/256 evidence where the invocation is equivalent). Assert warning-only passes, malformed/missing JSON fails, and a residual refusal independently fails the ordinary compound command. A nonzero analyzer exit must terminate the CI step. No full CI run commissioned for this card.
4. `git grep -n -E 'module-graph|host-domain-imports|game-authority/src'` over code and instructions: only the allowed list remains (Branch B keeps the reduced script's own references; the guard lists retired names). Preserve the source-list coverage fixture and its real native-prefix glob parsing.
5. Under MONO custody format only archived MONO-08 `PROOF.md` with the installed pinned Prettier; check that file and preserve all factual receipt contents. Record source checkpoint CI FAIL separately from the joint acceptance programme NOT RUN; do not attempt unrelated CI repairs.

**Test:** P1 and P3.

**Negative:** `pnpm repo:module-graph` and `pnpm repo:host-domain-imports` fail as missing scripts; `pnpm lint:deps` still refuses the fixture violations.

**Stop:** any import of a deleted file remains; `root-command-surface.test.mjs` fails; a carry row is open.

**Receipt:** diff; P1, P3, grep output.
