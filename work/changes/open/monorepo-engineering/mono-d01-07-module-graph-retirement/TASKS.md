# MONO-D01-07 | Task queue

- **Base:** `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`. Recheck the target, the selected branch (G-ISO) and `module-graph.mjs` for new restricted-subpath entries before T01. The §6.3 lines and the four script keys at `package.json` 35-38 already match this base.
- **State:** T01–T03 and T05 done 2026-12-07; T04 and T06 HELD: W6-04 (paused) writes `module-graph.{mjs,test.mjs}` and W6-05 requires `repo:module-graph:test`. Nothing is deleted.
- **Contract:** [CHANGE](CHANGE.md); ledger and anchors in [SOURCE-MAP](SOURCE-MAP.md).
- **Order:** T01 → T02 → T03 → T04 → T05 → T06, serial, one coordinator. Nothing is deleted before T06.

**Common rules:** linked Change worktree; no dependency or lock change; do not edit other Changes' packets; instructions are rewritten in place, never annotated; proof IDs refer to [PROOF](PROOF.md); stop when an anchor differs.

## T01 | Parity ledger audit | DONE
DEPTH=PATCH (no writes)

**Requires:** D01-06 joined; the G-ISO result recorded in CHANGE.

**Steps:**
1. For every ledger row, locate the existing fixture (file and test name) in `dependency-rules.test.mjs` or `module-graph.test.mjs` and record whether it asserts rule name and resolved path against the production config; list rows with no fixture.
2. For `drop` rows re-verify the justification in current source (`git ls-files` shows the retired package absent; `retired-identity` lists its name where the ledger says so).
3. Walk the constants named in SOURCE-MAP and assign each name to carried, retired-by-name or dropped-with-evidence.
4. Confirm the selected branch from CHANGE; if it still says "not yet determined", stop.

**Stop:** branch undetermined; a drop justification fails; a rule carrying a row is not at its intended severity.

**Receipt:** the ledger with fixture references and gaps.

## T02 | Complete the fixtures | DONE
DEPTH=PATCH

**Requires:** T01.

**May write:** `scripts/repo-tools/dependency-rules.test.mjs`, `scripts/repo-tools/dependency-rules-fixtures/**`, `.dependency-cruiser.cjs` (only a rule gap that T01 proves; no severity change).

**Steps:** add the missing positive and negative fixtures from the T01 gap list in the D01-05 harness; reuse the existing `module-graph.test.mjs` cases as the source of negative scenarios (port the scenario, not the engine). Include the type-only-cycle `drop` check and every `RETIRED_DB_EXPORT_SUBPATHS` name.

**Test:** `pnpm lint:deps:test`.

**Negative:** control run per added negative (delete the rule from the config copy; the fixture fails).

**Stop:** a row cannot be expressed by a native rule (record it; the row stays open and retirement is blocked).

**Receipt:** updated ledger; test output.

## T03 | Restricted-subpath and constants carry | DONE
DEPTH=PATCH

**Requires:** T02.

**May write:** `.dependency-cruiser.cjs`, `scripts/repo-tools/dependency-rules.test.mjs`, fixtures.

**Steps:**
1. `git grep -n RESTRICTED_SUBPATH_IMPORTERS` and every other table in `module-graph.mjs` that lists a package, subpath or importer. If W6-04 T06 has landed in `module-graph.mjs`, carry each `{subpath: allowed importers}` entry into the config's restricted-subpath section with a positive (allowed importer) and negative (any other importer) fixture. If the entry already lives in the config, only verify its fixture.
2. Carry any constant whose name T01 marked "carried" but has no rule entry.

**Test:** `pnpm lint:deps:test`; `pnpm lint:deps` exit 0.

**Stop condition (design §6.6):** a restriction present in `module-graph.mjs` is absent from the config.

**Receipt:** entry-by-entry table.

## T04 | Instructions to current state | HELD (commissioned W6 consumers, PROOF P2)
DEPTH=PATCH (DOCUMENT)

**Requires:** T03.

**May write:** `.agents/rules/architecture-boundaries.md` (L12, L111, L136), `REPOSITORY-STRUCTURE.md` (L116, L123), `.agents/rules/code-quality.md` (L152), `docs/technical/platform/verification-programmes.md` (L100), `scripts/repo-tools/README.md` (L3, L29, L31), `ENGINEERING.md` (the module-graph sentence only).

**Steps:** rewrite the owning sentences to the post-retirement truth, using the branch in CHANGE.
- L12: name the laws `lint:deps` enforces (apps to packages one way, no import of apps or tools, browser packages never reach server packages except `./schemas`, web peer isolation, deterministic workflow closure, DB package leaf, no cycles, retired names), state that `packages/README` family directories are navigation and no family matrix is encoded, and (Branch B) that the undeclared-workspace-import check is retained narrowly until native isolation passes its fixtures.
- L111: replace the stale activation bullet with the current web-family fact and the rule that applies; do not describe prior states.
- L136, `code-quality.md` L152, `REPOSITORY-STRUCTURE.md`: `pnpm lint:deps` and its real exit semantics (nonzero on `error` findings; graph needs a prior `pnpm build`).
- `verification-programmes.md` L100: remove the obsolete `module-graph` false positive and unresolved-relative warning clause only.
- `scripts/repo-tools/README.md`: rewrite L3 to the tools that remain; delete the AC08 and AC-M01 receipts.

**Test:** P4 greps; `python scripts/check_docs.py` if available.

**Negative:** a grep hit for `repo:module-graph` outside the allowed list (below) fails the card.

**Stop:** a sentence would need a second description of current behavior (rewrite the single owner instead).

**Receipt:** diff; grep output.

## T05 | Custodian hand-off and join condition | DONE
DEPTH=PATCH (no writes outside the receipt)

**Requires:** T04.

**Steps:**
1. Re-run the census of open packets that name `repo:module-graph` or `module-graph.mjs` as required proof (`git grep -n -E 'module-graph|repo:module-graph' -- work/changes/open`), excluding this group.
2. Give each custodian the replacement wording: "`pnpm build` then `pnpm lint:deps` (rules at their final severity) and, where the Change adds a restriction, a fixture in `dependency-rules.test.mjs`".
3. Join condition: for every hit, the packet is updated or closed by its custodian, or the owning Change is not commissioned and the coordinator records that its first dispatch will use `lint:deps`. A commissioned Change still running on `module-graph` blocks T06. Do not edit those packets here.

**Stop:** a commissioned Change depends on `module-graph` and its custodian has not migrated.

**Receipt:** the census with custodian and status.

## T06 | Retirement | HELD (commissioned W6 consumers, PROOF P2)
DEPTH=PATCH

**Requires:** T05 satisfied.

**May write (Branch A):** delete `scripts/repo-tools/{module-graph.mjs,module-graph-core.mjs,module-graph.test.mjs,host-domain-imports.mjs,host-domain-imports.test.mjs}`; root `package.json` (`scripts`); `scripts/repo-tools/root-command-surface.test.mjs` (`FORBIDDEN_ROOT_KEYS`).

**May write (Branch B, additionally):** reduce `scripts/repo-tools/module-graph.mjs`, `module-graph-core.mjs` and `module-graph.test.mjs` as described in CHANGE (keep the reduced files, do not delete); root `lint:deps` and `lint:deps:test` values.

**Steps:**
1. Branch A: delete the five files; remove the four root scripts; add `repo:module-graph`, `repo:module-graph:test`, `repo:host-domain-imports`, `repo:host-domain-imports:test` to `FORBIDDEN_ROOT_KEYS`.
2. Branch B: delete `host-domain-imports.mjs` and its test; reduce `module-graph-core.mjs` to the strongly-connected-component and runtime-edge logic the cycle checks need (delete the rest, or inline it into `module-graph.mjs` if that is smaller); reduce `module-graph.mjs` to the undeclared check, `package-dependency-cycle`, `package-source-cycle`, the retired-contracts manifest denial and fail-closed manifest reading, with `stripComments` moved in; reduce its test to those checks; set `lint:deps` to `depcruise … && node scripts/repo-tools/module-graph.mjs` and `lint:deps:test` to run both test files; remove the four old aliases and forbid them.
3. `git grep -n -E 'module-graph|host-domain-imports|game-authority/src'` over code and instructions: only the allowed list remains (Branch B keeps the reduced script's own references).

**Test:** P1 and P3.

**Negative:** `pnpm repo:module-graph` and `pnpm repo:host-domain-imports` fail as missing scripts; `pnpm lint:deps` still refuses the fixture violations.

**Stop:** any import of a deleted file remains; `root-command-surface.test.mjs` fails; a carry row is open.

**Receipt:** diff; P1, P3, grep output.
