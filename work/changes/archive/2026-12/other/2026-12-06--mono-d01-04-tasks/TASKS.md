# MONO-D01-04 | Task queue

- **Base:** `3a23a33037b8d5906a6ca857305ff316bca10c31`. Recheck the latest target and [drift](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/SOURCE-MAP.md#incoming-construction-drift) before T01.
- **State:** COMMISSIONED in Claude Code (2026-12-06); READY (readiness review at `e4d959c46`: READY WITH CONDITIONS, M1/M2 corrected). Web output ordering added to T05 (Next `.next` writers; supervisory correction).
- **Contract:** [CHANGE](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/CHANGE.md), with the exact strings in [SOURCE-MAP §Target](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/SOURCE-MAP.md#target-scripts-and-configs).
- **Shared path lock:** the coordinator holds root `package.json`, `turbo.json` and `code.yml` for the whole Change, serialized with INFRA B1.
- **Order:** T01 → T02 → T03 → T04 → T05 → T06 → T07, serial, one coordinator.

**Common rules for every card:**

- Work in the linked Change worktree only.
- `rm -rf` may target only the named package's `dist/` or `build/`.
- No dependency or lockfile change.
- Never change a test glob's selected file set.
- Proof IDs refer to [PROOF](../../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/PROOF.md).
- Stop when a script, tsconfig or anchor differs from SOURCE-MAP.

## T01 | Family A cure: db, authn, entitlements, db-migrations | PLANNER-READY (commission-gated)
DEPTH=PATCH

**Requires:** P0 baseline receipt for all census workspaces.

**May write:** for `packages/foundation/db`, `packages/platform/authn`, `packages/commerce/entitlements` and `tools/db-migrations`:
- `package.json`: the `build`, `typecheck`, `test` and `test:integration` values only
- `tsconfig.json`: `include` only
- a new `tsconfig.test.json`
- root `eslint.config.mjs`: add `'**/build/**'` next to `'**/dist/**'` in the global `ignores` (root `eslint .` does not read `.gitignore`; Prettier 3 does, so `.prettierignore` stays). `.dockerignore` is INFRA-owned: report, do not edit.

**Read:**
- the SOURCE-MAP rows and the Family A target table
- `packages/foundation/cache/tsconfig.test.json` and the cache `scripts`

**Steps:**
1. Narrow `tsconfig.json` `include` to src.
2. Create `tsconfig.test.json` exactly as SOURCE-MAP specifies. For Authn, add `scripts/**/*.ts`.
3. Replace the four scripts with the target strings.
4. db-migrations: keep `node --test scripts/rolling-guards.test.mjs` last. It needs its own `dist`, supplied by the Turbo `test → build` edge.

**Test:** P1 (inventory, `dist` equality and exports) for the four workspaces.

**Negative:** P2-A on `packages/platform/authn` and `packages/foundation/db`.

**Stop:**
- The test count differs from P0.
- `dist` differs other than by removing `dist/test/**` and, for Authn only, `dist/scripts/**`.
- A typecheck error appears in a test file. Report it; do not suppress it.

**Receipt:** diff; P1/P2 lines for each workspace.

## T02 | Family A cure with integration suites: usage, storyteller, document-collections | PLANNER-READY (commission-gated)
DEPTH=PATCH

**Requires:** T01.

**May write:**
- the same three file kinds for `packages/commerce/usage`, `packages/domain/storyteller` and `packages/platform/document-collections`
- the source comment line in each `test/fixtures/postgres.ts`: `dist/test/fixtures` becomes `build/test/fixtures`

**Read:**
- the SOURCE-MAP Family A rows and depth anchors
- the T01 diff

**Steps:** as T01, including the `test:integration` target.

**Test:**
- P1 for the three workspaces.
- Integration suites are compile-only: `tsc -p tsconfig.test.json`, then confirm that the `build/test/integration/*.integration.js` set equals the `test/integration/*.integration.ts` set. They need PostgreSQL, so they are not executed. Record NOT RUN.

**Negative:** P2-A on `packages/commerce/usage`.

**Stop:** as T01. Also stop if `permit.test.ts` cannot find `build/src/dispatch.js`.

**Receipt:** diff; P1/P2; integration file-set equality.

## T03 | API integration on native TypeScript | PLANNER-READY (commission-gated)
DEPTH=PATCH

**Requires:** T02.

**May write:**
- `tools/api-integration/package.json` (scripts)
- `tools/api-integration/tsconfig.json`
- root `package.json`: `test:auth` and `test:db` only
- `turbo.json`: the `@offscreen/api-integration#test` entry only

**Read:**
- SOURCE-MAP §Target, the API integration and root rows
- `packages/ai/models/tsconfig.agent-turn-test.json`

**Steps:**
1. Delete `build`.
2. Set `test`, `test:integration` and `typecheck` as specified.
3. Set the tsconfig options: `noEmit`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `rootDir "."`.
4. Rewrite `test:auth` and `test:db`.
5. Add the turbo package task.

**Test:**
- `pnpm --filter @offscreen/api-integration typecheck` passes.
- P1 counts equal P0.
- `pnpm exec turbo run test --filter=@offscreen/api-integration --dry=json` shows no `@offscreen/api-integration#build` and does include upstream `#build`.

**Negative:** P2-N.

**Stop:**
- A non-erasable-syntax or verbatim-import error that needs more than adding the `type` keyword to an import.
- Any test needs a relative `.ts` import.

**Receipt:** diff; dry-run task list; P1/P2.

## T04 | Family B clean builds and duplicate-compile removal | PLANNER-READY (commission-gated)
DEPTH=PATCH

**Requires:** T03.

**May write:** the `build` and `test` values (plus `test:integration` for cache) in the `package.json` of:
- `apps/api`, `apps/worker`
- `packages/domain/content-packages`
- `packages/foundation/{object-storage,observability,text-versioning,cache}`
- `packages/ai/{agents,models}`

**Read:** the SOURCE-MAP Family B rows.

**Steps:**
1. Prefix each `build` with `rm -rf dist && `.
2. Remove the leading `pnpm run build && ` or `tsc && ` from `test`, and from cache `test:integration`. Keep every remaining word.
3. Leave `ai/agents` and `ai/models` `test` scripts unchanged.

**Test:** P1 through `pnpm exec turbo run test --filter=<pkg>` for each of the nine.

**Negative:** P2-B on `packages/foundation/observability`.

**Stop:**
- Any test fails only when run through Turbo.
- `dist` differs from P0.

**Receipt:** diff; P1/P2-B including the s4 orphan observation.

## T05 | Native graph and fast-alias retirement | PLANNER-READY (commission-gated)
DEPTH=PATCH

**Requires:** T04.

**May write:**
- `turbo.json`
- root `package.json`: `test:fast` only
- `apps/web`, `packages/web/authn`, `packages/web/design-system` `package.json`: `test:fast` only
- `.github/workflows/code.yml`: the two test steps only
- `scripts/repo-tools/root-command-surface.test.mjs`

**Read:** the SOURCE-MAP §Graph rows.

**Steps:**
1. Apply the `turbo.json` row exactly, including the `@offscreen/web#typecheck` `dependsOn ["^build", "build"]` ordering edge.
2. Delete the four `test:fast` scripts.
3. Replace the two CI steps with one `Unit tests: pnpm test` step, keeping the `if:` expression.
4. Move `test:fast` from `REQUIRED_ROOT_KEYS` to `FORBIDDEN_ROOT_KEYS`.

**Test:** P3 and P4; `node --test scripts/repo-tools/root-command-surface.test.mjs`.

**Negative:**
- The P3 `.node-version` hash change.
- `pnpm exec turbo run test:fast` exits non-zero with no task.

**Stop:**
- Web test still schedules `@offscreen/web#build`.
- P4 fails.
- A Web task still reports a cache hit.
- `turbo run build typecheck --filter=@offscreen/web --dry=json` does not show `@offscreen/web#typecheck` depending on `@offscreen/web#build`, or shows `@offscreen/web#build` depending on `typecheck`.

**Receipt:** diff; dry-run excerpts; P3/P4.

## T06 | Affected selection without the retired task | PLANNER-READY (commission-gated)
DEPTH=PATCH

**Requires:** T05.

**May write:** `scripts/repo-tools/affected-check.mjs` and `scripts/repo-tools/affected-check.test.mjs`.

**Read:**
- `ALLOWED_TASKS` at `:11`
- `parseTurboDryRunJson` at `:177`
- the invalid-task branch at `:430-434`
- test helper `turboJson` at test `:27`

**Steps:**
1. Remove `test:fast` from `ALLOWED_TASKS`. The invalid-task error appends `; for the Web suite use pnpm exec turbo run test --filter=@offscreen/web`.
2. In `parseTurboDryRunJson`:
   - return `ok:false` unless `data.tasks` is an array
   - an entry whose `command` is `<NONEXISTENT>` is a valid placeholder and is omitted from `taskIds` and `packages`
   - any other entry lacking a non-empty `taskId`, `package` or `command` makes the plan `ok:false`
3. Preserve every existing fallback route: dirty, untracked, global, rename, unknown, nonancestor and missing ref.

**Test:** `node --test scripts/repo-tools/affected-check.test.mjs`, with new cases for:
- `--tasks test:fast` rejected with the guidance text
- a placeholder-only plan, which yields zero actionable tasks and the existing full fallback
- missing `tasks`
- an entry missing `command`

**Negative:** the malformed cases fail closed before `--run`.

**Stop:** the actual dry-run JSON shape differs from these field names.

**Receipt:** diff; test output.

## T07 | Current instructions | PLANNER-READY (commission-gated)
DEPTH=PATCH (DOCUMENT)

**Requires:** T06.

**May write:** the exact lines listed under SOURCE-MAP "Direct callers" and "Documentation of compiled paths and fast aliases", in these files:
- `ENGINEERING.md`
- `docs/runbooks/local-development.md`
- `docs/runbooks/local-integration-tests.md`
- `docs/runbooks/content-package-authoring.md`
- `.agents/rules/verification.md`
- `docs/technical/platform/verification-programmes.md`
- `apps/api/README.md`, `apps/worker/README.md`
- `packages/foundation/{cache,object-storage}/README.md`
- `packages/commerce/README.md`
- `packages/commerce/{entitlements,usage}/README.md`
- `tools/api-integration/README.md`, `tools/api-integration/test/README.md`

**Steps:** rewrite in place. Do not add notes.
- Direct test callers use `pnpm exec turbo run test --filter=<pkg>`.
- Compiled test paths read `build/test/...`.
- API integration runs `.ts` natively, and `test:auth` builds its dependencies.
- `verification.md:86` states the following:
  - compiled tests depend on their own `build`
  - Web, Authn Web, Design System and API Integration tests depend on `^build`
- `verification-programmes.md:99` describes the shipped B2 mechanism and no longer calls B2 deferred.
- `test:fast` is removed from `ENGINEERING.md:102` and `local-development.md:70`.

Leave the wiki-core self-test strings and historical receipts unchanged.

**Test:** P5 greps.

**Negative:** a P5 hit outside the allowed list fails.

**Stop:** a line now carries different meaning than SOURCE-MAP records.

**Receipt:** diff; grep output; then the coordinator runs P6.
