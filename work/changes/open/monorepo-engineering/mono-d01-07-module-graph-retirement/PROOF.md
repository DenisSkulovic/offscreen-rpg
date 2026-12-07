# MONO-D01-07 | Assigned proof

**Boundary.** Offline, linked Change worktree, Node 24.19.0, pnpm 11.19.0, after the frozen install and `pnpm build`. T01–T03 and T05 observed 2026-12-07 on `implementation/monorepo-engineering` `7db9f4af3`; T04 and T06 held (see P2). All other results NOT RUN. Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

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

**Restricted subpaths (T03, historical observation).** At `7db9f4af3` the table was absent. At main `7c896c717` W6-04 and W6-07b source are visible; the Usage composition and Temporal testing native restrictions remain outstanding. Execute the current T03 carry and record exact new fixture results before retirement.

## P2 | Callers and custody (T05)

The actual main and Wave VI open-packet census with custodian and status; every commissioned Change either closed or migrated with actual equivalent enforcement. Record explicit Wave VI consumer release and exact target/candidate revisions. Candidate composition can establish the replacement before release; packet edits alone are not release. No packet outside this group edited.

**Census (T05), `git grep` over `work/changes/open` and `work/designs` at `7db9f4af3`.** Commissioned and blocking: `wave-vi-first-playable/w6-04-usage-composition` (TASKS T06 lists `scripts/repo-tools/module-graph.{mjs,test.mjs}` as exclusive write paths and PROOF G01 requires the module graph; PAUSED at `088eb8192` until WVW-07/08 are on main) and `w6-05-models-agents-execution` PROOF (`pnpm repo:module-graph:test`); W6-07 and W6-07b share `module-graph.mjs`. Not commissioned: `administration-a` PROOF G1. Historical or archived mentions (`agent-foundation` receipts, `wave-v-writer` README, `ui-foundation`) are records, not consumers. **Current release state:** the historical census above is superseded by main `7c896c717`: W6-01/02/04/05/07b source-joined, W6-03/06/07/08 G01 still names the graph. T04/T06 candidate preparation may proceed; actual consumer release is required before retirement joins. Replacement proof includes `pnpm build`, `pnpm lint:deps`, `pnpm lint:deps:test` and applicable ESLint and domain/workflow-specific verification.

## P3 | Retirement (T06)

1. `pnpm lint:deps`, `pnpm lint:deps:test` and `node --test scripts/repo-tools/root-command-surface.test.mjs` pass.
2. `git grep -n -E 'repo:module-graph|repo:host-domain-imports|host-domain-imports|module-graph-core'` over `package.json`, `scripts`, `.github`, `.agents`, `docs`, `ENGINEERING.md`, `REPOSITORY-STRUCTURE.md`, `apps`, `packages`, `tools` returns nothing (Branch B additionally allows `module-graph.mjs` and its test, the CI and `lint:deps` references to them, and the architecture sentence naming the retained check). `work/**` historical records, archive, ledger and sessions are not rewritten.
3. Root script count: four fewer (Branch A) or four fewer with `lint:deps` redefined (Branch B).
4. The old scripts' missing-script failure is observed once.
5. Native CI JSON reporter is a direct invocation with the same production globs/config as the native prefix of `lint:deps`; zero errors and warnings-only pass, one and 256 errors fail jq, analyzer crash or missing/malformed report fail closed. Verify residual failures independently fail the compound command; no wrapping can silently pass CI. Record actual focused executions and inherited equivalent proof separately.

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm build`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm lint:web` and `pnpm lint:web:negatives`; `pnpm typecheck`; `pnpm test` with D01-04 counts; `node --test scripts/repo-tools/ci-change-scope.test.mjs scripts/repo-tools/root-command-surface.test.mjs`. The retired affected-check test is not a caller. Reuse unaffected exact-revision proof; focused T03/T06 enforcement, reporter and surface checks are indispensable for the retirement join. Full current-revision build/typecheck/test/format, CI and release qualification remain explicitly owned by design §10; do not waive them or infer PASS. Run a build prerequisite where required to validate actual emitted graph paths; do not commission unrelated heavy proof.

## Receipt shape

Per task: commit, diff paths, commands with exit code, the ledger with fixture references, the selected branch, the open-packet census, and every NOT RUN item.
