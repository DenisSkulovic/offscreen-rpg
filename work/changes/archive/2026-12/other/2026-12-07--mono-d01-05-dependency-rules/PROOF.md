# MONO-D01-05 | Assigned proof

**Boundary.** Offline source and fixture tests in the linked Change worktree on Node 24.19.0 and pnpm 11.19.0, plus the one authorized registry install in T02 (and its frozen reinstall). Temporary fixture workspaces install from local stubs only. Results below were observed on 2026-12-07 in the Change worktree; full CI and native qualification are NOT RUN.

**Out of scope, NOT RUN, owner or acceptance lead:** full CI on the changed workflow; frozen pruned API/Web installs and image builds; DB, Redis and Temporal integration; third-party browser closure and Next client chunks; Workflow replay and Activity closure.

## P0 | Baseline (T01)

Target, tool versions, workspace-versus-glob coverage table, and `module-graph.mjs --json` counts by code with exit status (reference for D01-06/07). `lint:deps` finding counts per rule after T03/T04 are the first D01-06 baseline.

## P1 | Lock delta (T02)

| Check | Pass |
|---|---|
| Files changed | `package.json` and `pnpm-lock.yaml` only |
| Importer entries | Only the root importer gains `dependency-cruiser` `18.9.0`; all others byte-identical |
| Existing resolution | No existing package, snapshot or peer-context line changes except `@typescript-eslint/eslint-plugin@8.70.0` `ignore` `7.0.9`→`7.0.17` and removal of the then-unreferenced `ignore@7.0.9` record (owner-authorized, one-time) |
| Closure size | 28 new package records (re-measured; a large difference stops) |
| Build scripts | No ignored-build warning, no `allowBuilds` edit |
| Reinstall | `pnpm install --frozen-lockfile` exit 0 |
| Lint regression | `pnpm lint` and `pnpm lint:quality` output identical to the base worktree after path normalization; `pnpm lint:web:negatives` passes |

## P2 | Fixture matrix (T05–T07)

For each row record rule name, resolved `to` path and result. Pass means the exact expected rule and path, not merely a nonzero exit.

- G-ISO: P, N1, N2, N3 (dev and optional), N4. Overall PASS/FAIL stated once.
- One positive and one negative per rule of design §4.3, the three browser-root shapes (the `apps/web/app` shape against ESLint), `@/` alias, `dist` exclusion and `dist` resolution, both `schemas` emitted shapes, cross-package cycle through distinct files, parse failure, missing-tree and malformed-manifest nonzero.
- Discriminating control: each negative fails when its rule is deleted from the config copy.
- `pnpm lint:web:negatives` count increases only by the T07 cases and still passes.

## P3 | Repository-scale refusal (T08)

In a disposable copy with `error` severity: exit status for 1 violation and for exactly 256 violations. If the 256 case exits 0, the `jq` step exists in `code.yml` and a run of the copy proves the step fails. The production config in the real tree stays all `warn`.

## P4 | Join gate (coordinator)

1. `pnpm exec prettier --check` over the files this Change adds (`.dependency-cruiser.cjs`, `dependency-rules.test.mjs`, the fixtures); repo-wide `pnpm format:check` already fails at the base and is not this Change's gate
2. `node --test scripts/repo-tools/root-command-surface.test.mjs`
3. `pnpm build`, then `pnpm lint:deps` (exit 0, findings reported) and `pnpm lint:deps:test`
4. `pnpm lint:web:negatives`
5. `pnpm typecheck` and `pnpm test` show no new failure against the counts recorded on the dispatch tip before the Change. D01-04's historical counts are not the baseline.

## Receipt shape

Per task: commit, diff paths, each assigned command with exit code, the P0–P3 tables, G-ISO result with the branch it selects for D01-07 (A: native passes, B: reduced check retained), and every item recorded NOT RUN.

## P5 | Native-gap discrimination and D01-07 parity obligations (2026-12-07)

The T05/T06 fixtures found guarantees that `module-graph.mjs` states but dependency-cruiser does not enforce. An expected-gap fixture passing does **not** mean the capability passes. One bounded discrimination pass (installed dependency-cruiser 18.9.0, existing fixtures, no new dependency) established the following. D01-07 retires `module-graph` only after each row is closed; none of these rows authorizes permanent retention of the legacy graph.

| Existing guarantee | Native observed behavior | Simplest sufficient replacement | Residual code | Evidence |
|---|---|---|---|---|
| Undeclared workspace import refused (`undeclared-production-import`) | N1/N2 refused (`no-unresolvable`); N3 (workspace only in `devDependencies`/`optionalDependencies`) resolved, not refused: G-ISO FAIL | Ratified D01-07 Branch B for this row only | Existing production-dependency-field check, scoped to this row | T05 G-ISO table |
| Package source cycle (`package-source-cycle`) | The T06 fixture was unrepresentative (pa's dist root is never reached). `--collapse '^packages/[^/]+/[^/]+'` produces the correct graph (pa->pb, pb->pa), but rules are validated before collapse, so no native rule fires on it. A source import between packages requires a declared dependency (N1 refuses undeclared), and Turbo rejects a manifest cycle: `turbo run build --dry` exits 1 listing the cycle edges; `pnpm install` is silent | Owner disposition: no artificial `build` scripts; keep the existing `package-dependency-cycle` and `package-source-cycle` checks (strongly connected components) in the reduced D01-07 Branch B script | Reduced `module-graph.mjs` cycle checks reusing the existing SCC and runtime-edge logic; D01-07 fixtures prove both | scratch run 2026-12-07 |
| `parse-failed` | The incumbent does **not** reject syntax errors: `collectSpecifiers` returns specifiers from `const = = ;` and `export {{{{` without throwing (`createSourceFile` recovers; `parseDiagnostics` is never read), so its `parse-failed` code fires only on thrown exceptions. dependency-cruiser also recovers (exit 0) | Owner disposition: accepted; `tsc` (the Turbo `build`/`typecheck` tasks) and ESLint own syntax validity (TS1134, exit 2); analyzer execution failure stays fail-closed | None | node/tsc runs 2026-12-07; T06 parse-failure fixture |
| `manifest-unreadable` | dependency-cruiser exits 0 | Owner disposition: accepted; `pnpm install --frozen-lockfile` exits 1 and `turbo run build` exits 1 on a malformed workspace manifest; the reduced residual manifest reader must still fail closed | Fail-closed manifest reading in the reduced script | scratch run 2026-12-07 |
| `source-list-unavailable` | A glob under a missing parent tree or a missing literal directory exits 1; a glob matching nothing under an existing tree exits 0 | A persistent coverage census: every `pnpm -r ls` workspace must be matched by a `lint:deps` glob (the T01 census as a test) | Owner-approved: one assertion in `dependency-rules.test.mjs` (T07a), over real source coverage; source-free workspaces pass | T01 census; T06 fail-closed fixtures |
| Retired identity | The rule matches the specifier or a `node_modules` path, so a retired-named workspace that resolves to a real directory is not caught | Add the resolved-directory alternative `^packages/[^/]+/(<retired names>)/` to the rule's `path`: a returned workspace is refused (verified in a scratch config). Owner disposition: apply (T07a). Manifest-level denial of the retired contracts dependency stays in the reduced D01-07 script unless an equivalent native enforcement is demonstrated | Retired-contracts manifest denial | scratch run 2026-12-07; T06 RI-G fixture |

### P5a | Rule-shape gaps pinned by T07 (open parity obligations for D01-06/D01-07)

Each is a named expected-gap fixture, not a passing guarantee. D01-06/D01-07 compare each against the incumbent's actual behavior and then fix the rule or record the accepted difference.

| Rule | Observed gap | Disposition |
|---|---|---|
| `schemas-pure` | Path-prefix match on `src/schemas`; a helper outside that prefix reaching `@offscreen/db` is not flagged | Compare with incumbent `schema-closure` semantics (D01-07 ledger) |
| `workflow-deterministic` | Checks workflow files only; a workflow importing a non-workflow helper that imports `node:fs` is not seen | Same comparison |
| `db-package-leaf` / `db-subpaths` | No test/stories exclusion: a `*.test.ts` inside `packages/foundation/db/src` importing another workspace is refused (`db-subpaths` unfixtured) | Decide with D01-06: add the test exclusion or accept |
| Computed `import(x)` / `require(x)` | Not seen by dependency-cruiser | Owned by D01-06's ESLint rule |

## P3a | Repository-scale refusal result (T08, observed 2026-12-07)

Disposable 1.5 GB copy (`rsync -a --exclude .git`, symlinks preserved, no hardlinked edited files), every rule changed to `error` in the copy only; the real tree stayed clean.

| Case | Exit code | `summary.error` |
|---|---|---|
| Baseline, 73 existing findings as errors | 73 | 73 |
| Baseline + 256 planted distinct `no-unresolvable` files (329 total) | 73 (329 mod 256) | 329 |
| Only the 256 planted files | **0** | 256 |
| Baseline + 183 planted (256 total) | **0** | 256 |

`depcruise` exits with the error count modulo 256, so exactly 256 errors exit 0, and `--output-type json` always exits 0. Decision: CI adds the `Dependency rule error gate` step (`pnpm -s lint:deps --output-type json > depcruise.json` then `jq -e '.summary.error == 0'`). Not run: an isolated single-violation case (the baseline already exits nonzero; the 73-error baseline exits 73) and the full CI workflow. The coverage assertion (T07a) checks that every source workspace has at least one tracked source file under a `lint:deps` glob; an uncovered sibling tree inside an otherwise covered workspace is not detected (root config files such as `next.config.ts` make a stricter per-file rule impractical).
