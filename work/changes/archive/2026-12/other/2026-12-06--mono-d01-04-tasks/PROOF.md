# MONO-D01-04 | Assigned proof

**Boundary.** This Change proves its result with offline source tests only, run in the linked Change worktree on Node 24.19.0, pnpm 11.19.0 and Turbo 2.10.13, after the frozen workspace install. All results are NOT RUN at planning.

**Out of scope.** The following are NOT RUN and belong to the acceptance lead or owner:

- CI
- pruned frozen install and image build
- DB, Redis and Temporal integration execution
- native qualification

**Rules for every step.**

- Remove only the named package's own `dist/`, `build/` or sentinel files.
- No network beyond the existing install, no services, no remote cache.

## Test-count capture (used by P0 and P1)

For each `node --test` invocation, record the reporter summary lines that match `^(# |ℹ )(tests|pass|fail|skipped|todo|cancelled) `. Sum them per workspace. `ℹ` is the spec reporter and `#` is the tap reporter.

## P0 | Baseline (before T01, at the Change base)

For every workspace in the [SOURCE-MAP census](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/SOURCE-MAP.md#workspace-census-and-technique):

1. Record the source test inventory: `git ls-files <ws>/test <ws>/scripts | grep -E '\.test\.(ts|mjs)$|\.integration\.ts$'`.
2. Run `rm -rf <ws>/dist <ws>/build`.
3. Run `pnpm exec turbo run build --filter=<pkg> --force`.
4. Record `(cd <ws> && find dist -type f | sort)`.
5. Run `pnpm exec turbo run test --filter=<pkg> --force --output-logs=full` and record the counts.

Integration suites get only the source inventory.

## P1 | Inventory and output equality (each Family task)

| Check | Pass condition |
|---|---|
| Test counts | `tests`, `pass`, `skipped`, `todo` equal P0; `fail` is 0, or equals P0 with the same named failures |
| Emitted test set (Family A) | `build/test/**/*.test.js` and `*.integration.js` map one-to-one onto the P0 `.ts` inventory |
| Production `dist` | After `rm -rf dist && pnpm exec turbo run build --filter=<pkg> --force`, the file list equals P0 minus `dist/test/**`, and, for Authn only, minus `dist/scripts/**`. Family B matches exactly. API integration has no `dist`. |
| Export targets | `node -e 'const p=require("./package.json"),fs=require("fs");const t=[p.main,...(JSON.stringify(p.exports??{}).match(/"\.\/dist[^"]*"/g)??[])].filter(Boolean).map(s=>s.replaceAll("\"",""));const m=t.filter(f=>!fs.existsSync(f));if(m.length){console.error(m);process.exit(1)}'` exits 0 in the workspace |

## P2 | Stale-sentinel negatives (one representative per family)

The sentinel test is `test('zz-sentinel', () => {})`.

| Family, representative | Pass condition |
|---|---|
| **A** (Authn, DB in T01; Usage in T02) | **s1.** Add `test/<unit or root>/zz-sentinel.test.ts`, then run the package `test` directly: count is P1 + 1 and the output names `zz-sentinel`. **s2.** Delete it and rerun: count equals P1, no `zz-sentinel` in the output, no `build/test/**/zz-sentinel.js`. **s3/s4.** Repeat add and delete through `pnpm exec turbo run test --filter=<pkg>`: s4 never executes it. |
| **B** (Observability) | **s1.** Add `src/zz-sentinel.ts` (`export const zz = 1;`) and `test/unit/zz-sentinel.test.mjs`, which imports `../../dist/zz-sentinel.js`. Run through Turbo: it executes. **s2.** Delete both and run through Turbo: it does not execute, and `dist/zz-sentinel.js` is absent (clean rebuild). **s3.** Restore both and run. **s4.** Delete both and run: the test does not execute. Record whether `dist/zz-sentinel.js` remains after an s4 cache restore. This is the expected, unreachable residual, not a failure. |
| **N** (API integration) | **s1.** Add `test/zz-sentinel.test.ts` and run `test`: it executes. **s2.** Delete it and rerun: it does not execute. Neither run creates `dist/` or `build/`. |

Delete every sentinel before the commit. The `git status` for the task must show only the card's write paths.

## P3 | Graph (T05)

1. Run `pnpm exec turbo run build typecheck test --dry=json`.
2. Check that the plan contains:
   - no `test:fast`
   - `@offscreen/web#test` depending on upstream `#build` but not on `@offscreen/web#build`
   - Authn Web, Design System and API Integration tests that have no own `#build`
   - each Family A or B `#test` depending on its own `#build`
   - `.node-version` in `globalCacheInputs`
3. Discriminating negative:
   1. Append a newline to `.node-version`.
   2. Run `pnpm exec turbo run build --filter=@offscreen/db --dry=json`. The task hash must differ.
   3. Revert the file.

## P4 | Web cache off and serialized `.next` writers (T05)

0. Run `pnpm exec turbo run build typecheck --filter=@offscreen/web --dry=json`. `@offscreen/web#typecheck` lists `@offscreen/web#build` in its dependencies, `@offscreen/web#build` does not list typecheck, and both report `cache: false`. A single green combined run alone is not the proof: the ordering edge is.

1. Run `pnpm exec turbo run build typecheck --filter=@offscreen/web` twice. Neither `@offscreen/web#build` nor `@offscreen/web#typecheck` reports a cache hit on the second run, which proves `cache: false`.
2. Run `pnpm exec turbo run build typecheck test --filter=@offscreen/web --force` once. It passes, and the log order shows the Web typecheck starting after the Web build has finished.

A transient generated-type failure in step 2 is a stop for planner decision. Do not retry until green.

## P4b | No undeclared writers and restored consumers (after T04 and T05)

1. **Static check.** Run the SOURCE-MAP census command. No `test*` script contains `pnpm run build`, or a bare `tsc` that emits into `dist`. Compiles that use `-p tsconfig.test.json` or `--noEmit` are allowed.
2. **Restored consumers.**
   1. After P2-B s4 has restored the Observability cache, run `pnpm exec turbo run typecheck test --filter=...@offscreen/observability`.
   2. Run the P1 export-target check in Observability.

   Both pass.
3. **Concurrent graph.** Run `pnpm exec turbo run build test --force` once. It passes, and `git status --porcelain` lists no generated file.

## P5 | Instruction greps (T07)

Run `git grep -n -E 'test:fast|dist/test/' -- ':!work/**' ':!**/archive/**' ':!scripts/repo-tools/wiki-core/**'` (the trailing slash keeps the legitimate `./dist/testing.js` export of `object-storage` out). Allowed hits: `tools/api-integration/scripts/d08-native*` ([gap](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/SOURCE-MAP.md#gaps)); `test:fast` in `scripts/repo-tools/root-command-surface.test.mjs` (`FORBIDDEN_ROOT_KEYS`, T05), `scripts/repo-tools/affected-check.test.mjs` (rejection case) and the `affected-check.mjs` guidance text (T06). Any other hit stops T07.

## P6 | Join gate (coordinator, after T07)

Run the following in order:

1. `pnpm format:check`
2. `pnpm typecheck`
3. `node --test scripts/repo-tools/affected-check.test.mjs scripts/repo-tools/root-command-surface.test.mjs`
4. `pnpm test`

The summed `pnpm test` counts equal the P0 total.

`pnpm build` runs only if the commission includes the Next production build.

## Receipt shape

For each task, record:

- the task commit and diff paths
- each assigned command with its exit code
- the P1 table: workspace, P0 counts, after counts, `dist` delta and exports result
- the P2 outcome for each step
- every required check that did not run, recorded as NOT RUN

The join receipt adds the P3 to P6 results, including P4b, and lists the NOT RUN acceptance items above.
