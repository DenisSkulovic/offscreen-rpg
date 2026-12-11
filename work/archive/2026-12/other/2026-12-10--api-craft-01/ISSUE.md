# API-CRAFT-01 | Nest provider naming and layout

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. The owner directed the join to `main` on 2026-12-07. An independent focused review was not performed. Not qualified. Not an architectural acceptance.
**Kind:** implementation (behavior-preserving refactor).
**Authority:** Owner compact direct commission (API-CRAFT-01), investigation depth compact direct route.
**Integration target:** `main`, owner-directed squash. Independent review was not performed.

## Baseline

| Ref                                  | SHA                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| Branch HEAD (actual baseline)        | `64049eaebd542b29d9a2c2808f1c6791e96c2e61`                                                   |
| `origin/main` at planner observation | `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`                                                   |
| Worktree / branch                    | `/home/dskul/projects/offscreen-rpg-api-craft-01` · `change/api-craft-01-nestjs-conventions` |

## Outcome

Rename internal “surface” vocabulary to runtime/providers/dependencies; relocate shared operation bindings into `*.providers.ts`; reconcile `apps/api/README.md` and `.agents/rules/stack-server.md` NestJS section. HTTP routes, bodies, guards, admission and domain calls unchanged. A follow-up correction reverted the missing-`request.res` `RefusalError('unavailable')` guard in SSE handlers because it ran after the stream was opened and changed failure behavior relative to `request.res!`.

## Scope and exclusions

**In:** `apps/api/src`, `apps/api/README.md`, `apps/api/test` import paths, `.agents/rules/stack-server.md`, this Change record and `work/changes/open/README.md` entry.

**Out:** domain packages, Story Play decomposition, HTTP transport convergence, `configure-http.ts` origin error body (recorded finding), `@nestjs/testing`, lockfile changes.

**Excluded finding:** `apps/api/src/bootstrap/configure-http.ts` lines 32–38 — mutation Origin middleware returns `{ code: 'invalid_origin' }` instead of RFC 9457 Problem Details; not modified in this Change.

## Acceptance

**Positive:** build, typecheck, tests and dependency lint pass; dist emits renamed modules; `createApp({ story })` option key preserved.

**Negative:** route paths, methods, status codes, response shapes, guard order and package operation arguments unchanged.

## Proof (executed on candidate)

| Command                                                                                    | Result                                                                                         |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `pnpm install --offline --frozen-lockfile`                                                 | PASS (lockfile unchanged)                                                                      |
| `pnpm exec turbo run build --filter=@offscreen/api...`                                     | PASS (17 tasks)                                                                                |
| `pnpm --filter @offscreen/api typecheck`                                                   | PASS                                                                                           |
| `pnpm --filter @offscreen/api test`                                                        | PASS (62/62)                                                                                   |
| `pnpm lint:deps`                                                                           | PASS (0 errors; 13 pre-existing warnings)                                                      |
| `pnpm repo:code-quality:changed --base main`                                               | FAIL — `npm_execpath` invokes missing `pnpm` binary path (known WEB-HTTP-01 environment issue) |
| `pnpm exec prettier --check` on 25 changed `.ts` + stack-server.md + apps/api/README.md    | PASS                                                                                           |
| `pnpm exec eslint --config eslint.quality.config.mjs --max-warnings 0` on 25 changed `.ts` | PASS                                                                                           |

## planned-impact.v1

| Plane         | Change                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------- |
| **Product**   | unchanged — no player-facing promise or route contract change                                       |
| **Technical** | changed: `.agents/rules/stack-server.md` NestJS section; `apps/api/README.md` engineer entry        |
| **Code**      | changed: `apps/api` renames and provider splits; negative: HTTP/admission/domain behavior unchanged |
| **Related**   | changed: `work/changes/open/README.md` current entry                                                |

## Handoff

The owner directed the squash onto local `main` on 2026-12-07. Independent focused review was not performed. The Origin-check body in `configure-http.ts` remains the excluded finding. Not qualified.
