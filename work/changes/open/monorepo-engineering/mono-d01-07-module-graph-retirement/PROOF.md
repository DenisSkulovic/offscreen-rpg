# MONO-D01-07 | Assigned proof

**Boundary.** Offline, linked Change worktree, Node 24.19.0, pnpm 11.19.0, after a frozen offline install and `pnpm build`; no dependency or lockfile change. T01–T02 observed 2026-12-07 at `7db9f4af3`; T03, T05 and T06 observed 2026-12-07 on the candidate with main `e5944dac4` merged. Workspace enumeration, both `lint:deps:test` suites, the residual check and `lint:deps` re-observed after review correction; the CI gate evidence is reused, its step unchanged. Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

## P1 | Parity (T01, T02, T03)

| Check | Pass |
|---|---|
| Carry rows | Every carry row (27 codes plus the four operational codes) has a positive and a negative fixture asserting rule name and resolved path against the unchanged production config |
| Drop rows | Each justification re-verified in source (absent package, `retired-identity` name, `tsPreCompilationDeps false` fixture) |
| Controls | Each negative fails when its rule is removed from the config copy |
| Restricted subpaths | Usage composition exact two-package allowlist and Temporal testing export enforced at error against the production config; actual allowed/resolved and refused edges with remove-rule controls; coordinate Wave VI complementary ESLint enforcement; every other accepted live entry carried |
| Manifest-only DB contracts | Existing `lint:deps:test` checks real DB manifest and mutation negatives for all dependency fields and public export keys; no source import is needed for refusal; forbidden DB subpath unresolved specifiers remain hard errors under the existing workspace-specific no-unresolvable rule |
| G-ISO | The selected branch matches D01-05's recorded result; Branch A requires all undeclared cases refused on a real pnpm install, Branch B keeps those cases in the reduced test |

**Observed (T01–T03).** Ledger audit against `module-graph.mjs` at `7db9f4af3` and the D01-05 harness. Controls: removing `story-engine` from the config fails 2 tests; downgrading `no-unresolvable` for `@offscreen/*` to `warn` fails the suite; setting `tsPreCompilationDeps` to `true` fails the type-only cycle fixture. `lint:deps:test` 21/21 (was 19); `lint:deps` 0 errors, 70 warnings.

| Ledger row | Disposition | Fixtures |
|---|---|---|
| `undeclared-production-import`, `undeclared-test-import` | retained residual (Branch B); native `no-undeclared` covers third-party | G-ISO P, N1, N2, N3a, N3b (pinned gap), N4; UD-P, UD-N1–N3b; DD-P, DD-P2, DD-P3, DD-N1 |
| `unknown-workspace-package`, `unknown-export-subpath` | **corrected**: `no-unresolvable` was `warn` for everything, so these two errors had become advisory. It is now `error` for `@offscreen/*` and `warn` for other packages (two external findings, owners unchanged) | UR-N1, UR-N2, UR-N4 (new), DS-N3; severity asserted |
| `unresolved-relative` (warning) | `no-unresolvable` warn, same severity | UR-N3, UR-N5 and UR-N6 (new) |
| `parse-failed`, four fail-closed operational codes | TypeScript and ESLint own parse failure; pnpm and Turbo own malformed manifests (owner disposition); the reduced script keeps fail-closed manifest reading | FC-N1–N4 pinned |
| `package-dependency-cycle`, `package-source-cycle` | retained residual (Branch B) | module-graph.test cycle cases kept |
| `domain-runtime-cycle` | a warning in `module-graph` ("observed, not newly forbidden"), so native `no-cycle` at `warn` is equal severity | CY-N1, folder cycle |
| `package-type-only-cycle`, `domain-type-only-cycle` (warnings) | drop | type-only cycle fixture (new), control proven |
| `forbidden-db-workspace-dependency`, `forbidden-db-domain-source-import` | `db-package-leaf`; `module-graph` checks production source only, native also refused test files in `db/src` (DL-G): **corrected** with the standard test and stories exclusion | DL-P1, DL-N1, DL-P2 (was the gap) |
| `forbidden-db-export-subpath`, `forbidden-retired-db-import` | `no-unresolvable` and `db-subpaths`, `retired-identity` | DS-P1/N1/N2, RI-N2 and RI-E for all 13 retired subpaths |
| `forbidden-migration-tool-runtime-closure` | `no-import-tool` | IT-P, IT-N |
| `forbidden-sql-free-closure` | `sql-free`, `browser-no-server`: web closure is covered by the direct-edge rules (a browser file can import no non-web workspace file except `./schemas`). The one live closure root, `@offscreen/entitlements`, has no workspace or SQL dependency; a test pins that, so adding one forces the rule to follow the closure | SF-*, EX-P7–P10, entitlements leaf assertion (new) |
| persistence-leaf, engine/lab, authority-writer rows | drop (packages absent in `git ls-files`) and named in `retired-identity` | RI-E for each retired name |
| `forbidden-production-application-import`, `forbidden-retired-contracts-*`, `forbidden-private-authority-protocol`, `forbidden-pure-to-application` | `retired-identity`; the manifest-level contracts denial stays in the reduced script | RI-P, RI-N1, RI-G, RI-E for each of the nine names; coverage test ties the lists to the config |

**Gap dispositions (D01-05 PROOF §P5a).** `DL-G`: closed (above). `WD-G`: `module-graph` has no workflow-determinism check at all (the string appears only as a retired package name), so no guarantee is lost; the rule stays a graph pre-check and the transitive closure belongs to the Temporal bundler and replay (NOT RUN). `SP-G`: `module-graph` has no schema-purity check; `schemas-pure` stays `warn` (one Usage `node:crypto` finding), and `sql-free` at `error` already covers the schema paths. Both stay pinned expected gaps, not parity obligations.

**Restricted subpaths and manifest contracts (T03).** `lint:deps:test` 30/30.

| Entry | Enforcement | Fixtures |
|---|---|---|
| `@offscreen/usage/composition` | `usage-composition-importers`, `error` | allowed: story-play and Usage, source and tests; refused: another domain package and a host, source and tests; root export stays open; remove-rule controls |
| temporal-payloads `./testing` | `testing-subpath-test-only`, `error`, now naming both packages | TP-P1, TP-N1, TP-P2; object-storage TS cases unchanged |
| DB dependency fields and export keys | assertion on the real manifest | mutated negatives for all four fields, config outside `devDependencies`, an alias export, a missing export |
| Unresolved DB subpath | existing `no-unresolvable` for `@offscreen/*` | DS-N3, severity now asserted |

No source on main or on the Wave VI target imports `@offscreen/usage/composition` outside Usage yet, so that rule is proven on fixtures only.

## P2 | Callers and custody (T05)

The actual main and Wave VI open-packet census with custodian and status; every commissioned Change either closed or migrated with actual equivalent enforcement. Record explicit Wave VI consumer release and exact target/candidate revisions. Candidate composition can establish the replacement before release; packet edits alone are not release. No packet outside this group edited.

**Census (T05).** Main `e5944dac4`; Wave VI target `fc1c53e3a` (W6-01 to -05 and -07b joined at source scope).

| Consumer | G01 asks of the graph | Replacement |
|---|---|---|
| W6-06 | module graph; Usage composition lint | `pnpm build`, `pnpm lint:deps`, `pnpm lint:deps:test`, ESLint |
| W6-07 | module graph; workflow import graph | the same, plus its own workflow import-graph test |
| W6-08 | no domain package imports `@nestjs/*`; `./schemas` imports no server module | no domain manifest declares `@nestjs/*` and `no-undeclared` refuses an undeclared import; `sql-free` (`error`) and `schemas-pure` (`warn`) cover schemas |
| Administration A (uncommissioned) | `repo:module-graph` | record the replacement before first dispatch |

**Composition with Wave VI** (disposable worktree, `fc1c53e3a` merged into the candidate, one work-record conflict, removed afterwards): install and build pass; residual 0 errors; no restricted-subpath, retired-name, browser or SQL violation; `lint:deps` shows only the baseline error below. Wave VI release is **not established**.

## P3 | Retirement (T06)

1. `pnpm lint:deps`, `pnpm lint:deps:test` and `node --test scripts/repo-tools/root-command-surface.test.mjs` pass.
2. `git grep -n -E 'repo:module-graph|repo:host-domain-imports|host-domain-imports|module-graph-core'` over `package.json`, `scripts`, `.github`, `.agents`, `docs`, `ENGINEERING.md`, `REPOSITORY-STRUCTURE.md`, `apps`, `packages`, `tools` returns nothing (Branch B additionally allows `module-graph.mjs` and its test, the CI and `lint:deps` references to them, and the architecture sentence naming the retained check). `work/**` historical records, archive, ledger and sessions are not rewritten.
3. Root script count: four fewer (Branch A) or four fewer with `lint:deps` redefined (Branch B).
4. The old scripts' missing-script failure is observed once.
5. Native CI JSON reporter is a direct invocation with the same production globs/config as the native prefix of `lint:deps`; zero errors and warnings-only pass, one and 256 errors fail jq, analyzer crash or missing/malformed report fail closed. Verify residual failures independently fail the compound command; no wrapping can silently pass CI. Record actual focused executions and inherited equivalent proof separately.

**Observed (T06).**

| Check | Result |
|---|---|
| `node --test` command surface and CI scope | 9/9 |
| `pnpm lint:deps:test` (both suites) | 32/32 |
| residual `module-graph.mjs` on the repository | 0 errors, 0 warnings, 27 packages |
| `pnpm lint:deps` | FAIL, 1 error (baseline, below), 12 warnings |
| four retired aliases | `ERR_PNPM_NO_SCRIPT` |
| retired-name grep | only the surface guard |
| CI gate step on a disposable fixture | passes zero errors and warnings only; fails one error, 256 errors (the compound command exits 0 there, as expected), analyzer crash, missing tree, and a missing, empty, malformed or summary-less report |
| residual-only violation | native gate passes, `lint:deps` fails |

`tools/storyteller-publish` was outside the `lint:deps` globs although the incumbent read it; the globs and the CI gate now include it. The residual takes its workspaces from `pnpm -r ls --depth -1 --json`, so nested patterns are discovered; the incumbent parsed the patterns by hand and a nested one made it load no packages and pass. pnpm accepts nameless and duplicate workspaces and reports an empty inventory as success, so the residual refuses those, a failed or unavailable enumeration, paths outside the root and unreadable or inconsistent manifests. Fixtures cover nested and ordinary discovery with a retired dependency and an undeclared import detected.

## Open before the retirement join

1. **Wave VI release** (T05).
2. **Baseline `lint:deps` error:** `packages/foundation/temporal-payloads/src/testing.ts` imports `@temporalio/worker`, a devDependency (`no-dev-dep-in-production`). It predates this Change; the incumbent never checked third-party imports. Owner: temporal-payloads. Recommended: declare it as an optional peer dependency, which the rule already allows. While it stands, `&&` also stops the residual check from running inside `lint:deps`.
3. **Narrowed scope, awaiting owner approval (not approved):** the incumbent refused `@offscreen/application` imports in `scripts/repo-tools/*.mjs` too; `lint:deps` does not read `scripts/`. The package does not exist, so such an import already fails at run time. Recommended: accept.
4. **Wave VI consumer migration and complementary ESLint enforcement (Wave VI owns both):** the comment at the top of `packages/commerce/usage/src/composition/index.ts` still says "the module graph" enforces importers; their open packets still name it. Replace with `pnpm lint:deps`.
5. Unrelated Wave VI lint error seen in composition: unused `SeededPassage` in `story-play/test/integration/publication-relations.integration.ts`.

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm build`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm lint:web` and `pnpm lint:web:negatives`; `pnpm typecheck`; `pnpm test` with D01-04 counts; `node --test scripts/repo-tools/ci-change-scope.test.mjs scripts/repo-tools/root-command-surface.test.mjs`. The retired affected-check test is not a caller. Reuse unaffected exact-revision proof; focused T03/T06 enforcement, reporter and surface checks are indispensable for the retirement join. Full current-revision build/typecheck/test/format, CI and release qualification remain explicitly owned by design §10; do not waive them or infer PASS. Run a build prerequisite where required to validate actual emitted graph paths; do not commission unrelated heavy proof.

## Receipt shape

Per task: commit, diff paths, commands with exit code, the ledger with fixture references, the selected branch, the open-packet census, and every NOT RUN item.
