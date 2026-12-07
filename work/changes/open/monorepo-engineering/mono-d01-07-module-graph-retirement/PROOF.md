# MONO-D01-07 | Assigned proof

**Boundary.** Offline, linked Change worktree, Node 24.19.0, pnpm 11.19.0, after a frozen offline install and `pnpm build`; no dependency or lockfile change. T01–T02 observed 2026-12-07 at `7db9f4af3`; T03, T05 and T06 observed 2026-12-07 on the candidate with main `e5944dac4` merged; the results below are from the candidate with main `9290934c5` merged and the Wave VI prerequisite corrections applied, after a frozen offline install and `pnpm build`. Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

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

**Restricted subpaths and manifest contracts (T03).**

| Entry | Enforcement | Fixtures |
|---|---|---|
| `@offscreen/usage/composition` | `usage-composition-importers`, `error` | allowed: story-play and Usage, source and tests; refused: another domain package and a host, source and tests; root export stays open; remove-rule controls |
| temporal-payloads `./testing` | `testing-subpath-test-only`, `error`, now naming both packages | TP-P1, TP-N1, TP-P2; object-storage TS cases unchanged |
| DB dependency fields and export keys | assertion on the real manifest | mutated negatives for all four fields, config outside `devDependencies`, an alias export, a missing export |
| Unresolved DB subpath | existing `no-unresolvable` for `@offscreen/*` | DS-N3, severity now asserted |
| NestJS in domain packages (Wave VI) | `domain-no-nestjs`, `error`, for runtime edges; ESLint `no-restricted-imports` also refuses type imports | NJ-N source, test and unresolved specifier; NJ-P other families |

No source on main or on the Wave VI target imports `@offscreen/usage/composition` outside Usage yet, so that rule is proven on fixtures only.

## P2 | Callers and custody (T05)

The actual main and Wave VI open-packet census with custodian and status; every commissioned Change either closed or migrated with actual equivalent enforcement. Record explicit Wave VI consumer release and exact target/candidate revisions. Candidate composition can establish the replacement before release; packet edits alone are not release. No packet outside this group edited.

**Release (T05).** Wave VI released the incumbent on its target at `cbef9aba0` (tip observed `6b23513dd`), on condition that the reduced manifest and cycle checks stay inside `lint:deps` and `domain-no-nestjs` stays with its fixtures. This candidate meets both. Wave VI moved its W6-06, W6-07 and W6-08 source gates to the native checks on that target; main's copies of those packets (and W6-03's) still name the module graph until Wave VI integrates them. Administration A (uncommissioned) names `repo:module-graph` and records the replacement before first dispatch.

**Prerequisite corrections carried from Wave VI** (`1ac496e37`, `c0ac3e999`; those hunks only, not the branch): `domain-no-nestjs` and its fixtures, the two ESLint restrictions, the optional `@temporalio/worker` peer of temporal-payloads (lockfile equals main) and the Usage composition comment.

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
| `pnpm lint:deps:test` (both suites) | 33/33 |
| residual `module-graph.mjs` on the repository, inside `lint:deps` | 0 errors, 0 warnings, 27 packages |
| `pnpm lint:deps` | PASS, 0 errors, 9 warnings |
| CI JSON gate command on the repository, same globs as `lint:deps` | 0 errors, 9 warnings; `jq` passes |
| ESLint, `packages/domain` and Usage source | no restriction lost against main's config; 9 errors identical under main's config, in files this Change does not edit |
| four retired aliases (earlier observation) | `ERR_PNPM_NO_SCRIPT` |
| retired-name grep (earlier observation) | only the surface guard |
| CI gate step on a disposable fixture (earlier observation, step logic unchanged) | passes zero errors and warnings only; fails one error, 256 errors (the compound command exits 0 there, as expected), analyzer crash, missing tree, and a missing, empty, malformed or summary-less report |
| residual-only violation (earlier observation) | native gate passes, `lint:deps` fails |

`tools/storyteller-publish` was outside the `lint:deps` globs although the incumbent read it; the globs and the CI gate now include it. The residual takes its workspaces from `pnpm -r ls --depth -1 --json`, so nested patterns are discovered; the incumbent parsed the patterns by hand and a nested one made it load no packages and pass. pnpm accepts nameless and duplicate workspaces and reports an empty inventory as success, so the residual refuses those, a failed or unavailable enumeration, paths outside the root and unreadable or inconsistent manifests. Fixtures cover nested and ordinary discovery with a retired dependency and an undeclared import detected.

## Open before the retirement join

1. Focused confirmation of the reconciled candidate.
2. The P4 join gate, apart from the focused checks above.

**Owner approval (M01, 2026-12-07).** The incumbent also refused `@offscreen/application` imports in `scripts/repo-tools/*.mjs`; `lint:deps` does not read `scripts/`. The owner approved retiring that obsolete restriction; the package does not exist.

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm build`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm lint:web` and `pnpm lint:web:negatives`; `pnpm typecheck`; `pnpm test` with D01-04 counts; `node --test scripts/repo-tools/ci-change-scope.test.mjs scripts/repo-tools/root-command-surface.test.mjs`. The retired affected-check test is not a caller. Reuse unaffected exact-revision proof; focused T03/T06 enforcement, reporter and surface checks are indispensable for the retirement join. Full current-revision build/typecheck/test/format, CI and release qualification remain explicitly owned by design §10; do not waive them or infer PASS. Run a build prerequisite where required to validate actual emitted graph paths; do not commission unrelated heavy proof.

## Receipt shape

Per task: commit, diff paths, commands with exit code, the ledger with fixture references, the selected branch, the open-packet census, and every NOT RUN item.
