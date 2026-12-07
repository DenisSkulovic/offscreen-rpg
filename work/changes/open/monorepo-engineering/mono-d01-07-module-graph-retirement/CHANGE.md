# MONO-D01-07 | Retire `module-graph` and `host-domain-imports`

**State: COMMISSIONED (dependency-gated), 2026-12-07.** Independent readiness review 2026-12-07 against main `586d07efc`: no Critical or High. The §6.3 code lines in `module-graph.mjs` are unchanged from the earlier verification. The owner commissioned this Change in the same batch as MONO-D01-05 through -08. Dispatch only after MONO-D01-06 has joined. If a real commissioned consumer still requires `repo:module-graph`, this Change waits and MONO-D01-08 continues. No further owner commission is required. Not Done; no source changed. [Group](../README.md) · [Tasks](TASKS.md) · [Source map](SOURCE-MAP.md) · [Proof](PROOF.md).

**Predecessors:** [MONO-D01-06](../../../archive/2026-12/other/2026-12-07--mono-d01-06-rule-enforcement/CHANGE.md) joined (rules at final severity, ESLint computed-import refusal), hence D01-05. D01-04 and INFRA B1a/B1b are already on main. D01-07 and [D01-08](../../../archive/2026-12/other/2026-12-07--mono-d01-08-native-affected/CHANGE.md) are independent of each other after D01-06 but share root files, so they join serially through the root custodian; the later refreshes on the landed tip. T06 still waits while a commissioned Change requires `repo:module-graph`. On this main that set is W6-04 and W6-05; T05 re-greps at dispatch.

## Authority

[Wave VII design](../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md) §6.1 (disposition), §6.3 (the 27-code parity table), §6.6 steps 4–5, §8 row D01-07, §11 (durable owners, required `architecture-boundaries` L12 rewrite). Owner-ratified 2026-12-06 including the §4.3 conditional fallback. "Existing enforcement retained until equivalent safeguards pass": nothing is deleted before the parity ledger is complete.

## Outcome

Branch is fixed by D01-05's recorded G-ISO result (the planner writes it here at D01-05 join). D01-05 T05 recorded G-ISO FAIL (a workspace listed only in `devDependencies` or `optionalDependencies` is not refused), so **Branch B** applies, expanded by the owner-authorized dispositions of D01-05 [PROOF §P5](../../../archive/2026-12/other/2026-12-07--mono-d01-05-dependency-rules/PROOF.md#p5--native-gap-discrimination-and-d01-07-parity-obligations-2026-12-07).

**Common to both branches**

1. Every `carry` row of the §6.3 table (27 codes), and the four fail-closed operational codes found at verification ([SOURCE-MAP](SOURCE-MAP.md#parity-ledger)), has a positive and a negative fixture against the production `.dependency-cruiser.cjs`, asserting rule name and resolved path; every `drop` row has its justification re-verified in current source. Every restricted-subpath entry present in `module-graph.mjs` at dispatch (W6-04 T06) is carried into the config with a fixture.
2. `host-domain-imports.mjs` and its test are deleted (its host root `apps/game-authority/src` does not exist; `apps/` holds `api`, `web`, `worker`).
3. Root `repo:host-domain-imports`, `repo:host-domain-imports:test`, and (Branch A) `repo:module-graph`, `repo:module-graph:test` are removed from `package.json` and added to `FORBIDDEN_ROOT_KEYS`.
4. Current instructions are rewritten in place (no notes, no correction layer): `architecture-boundaries.md` L12, L111, L136; `REPOSITORY-STRUCTURE.md` L116 and L123; `code-quality.md` L152; `docs/technical/platform/verification-programmes.md` L100; `scripts/repo-tools/README.md` L3, L29, L31; the module-graph sentence in `ENGINEERING.md` L92. The L12 rewrite states the laws `lint:deps` actually enforces and encodes no family-direction matrix. L111 states the current web family (the "activation work not yet done" bullet is stale: `packages/web/*` exists and is in `pnpm-workspace.yaml`).
5. Open packets owned by others that name `repo:module-graph` as proof are **not edited here**. The census and the replacement wording go to their custodians; retirement joins only when none of them is commissioned and still pending on it ([TASKS T05](TASKS.md#t05--custodian-hand-off-and-join-condition--planned)).

**Branch A (G-ISO PASS: native isolation refuses every undeclared workspace import case).** Delete `module-graph.mjs`, `module-graph-core.mjs`, `module-graph.test.mjs`. No executable caller remains.

**Branch B (G-ISO FAIL: any undeclared case resolved).** Reduce `module-graph.mjs` to exactly these checks: (1) the manifest-versus-specifier check (`undeclared-production-import`, `undeclared-test-import`; production accepts only `dependencies` and `peerDependencies`); (2) `package-dependency-cycle` and `package-source-cycle`, reusing the existing strongly-connected-component and runtime-edge logic (the owner declined requiring a `build` script per workspace, and dependency-cruiser rules are validated before `--collapse`, so no native rule closes this); (3) the manifest-level denial of the retired contracts dependency; (4) fail-closed manifest reading (a malformed manifest is an error, never skipped). Keep the AST specifier collection and the small `stripComments` helper moved in from the deleted `host-domain-imports.mjs`, and only the part of `module-graph-core.mjs` the cycle checks need. Syntax validity is owned by TypeScript and ESLint, not by this script (the incumbent never read `parseDiagnostics`); malformed manifests are also rejected natively by `pnpm install --frozen-lockfile` and Turbo. Delete every other check, policy and reporting function. Reduce `module-graph.test.mjs` to those checks, including the devDependency, optionalDependency, peer and test-file cases, a cross-package source cycle through distinct files and a manifest cycle, a malformed manifest failing closed, and the retired-contracts denial. MONO owns it. `lint:deps` becomes `depcruise … && node scripts/repo-tools/module-graph.mjs`, so the existing CI `Dependency rules` step runs both; `lint:deps:test` also runs the reduced test. `repo:module-graph(:test)` aliases are still removed. No new script, no new dependency. Removal triggers: the D01-05 expected-gap fixtures for the undeclared-import cases flip to refused natively, and a native rule validated on the collapsed package graph (or an equivalent proven native guarantee) closes the cycle rows; a later MONO Change then deletes the corresponding checks. This does not authorize retaining any other legacy check.

## Scope and exclusions

Only the paths in [TASKS](TASKS.md). Not in scope: `affected-check` (D01-08), other repo-tools, `ci-change-scope`, `changed-code-quality`, `infra/images/common/workspace-graph.mjs`, historical receipts, archived work, other Changes' packets, dependency or lock edits.

## Custody and dependencies

Root `package.json` and `root-command-surface.test.mjs` have one custodian at a time, serialized with D01-08 and INFRA. `.dependency-cruiser.cjs` may be touched only to add carried restricted-subpath entries and missing parity fixtures' rules. The instruction files above are single-writer in this Change except `ENGINEERING.md` (also D01-08, disjoint sentences; the later join rebases). No retirement while any carry row lacks fixtures or any restricted subpath lacks its entry.

## Execution

One coordinator, serial T01 → T06. Proposed branch `change/mono-d01-07-module-graph-retirement`, linked worktree, normal guard/join lock/archive/retirement; deletions are Git-recoverable and no compatibility alias remains. No installs, services or paid calls.

## Proof and closure

[PROOF](PROOF.md). Full CI and qualification are NOT RUN. Closure: the planner updates the group README row and, if Branch B, records the retained check and its removal trigger there.
