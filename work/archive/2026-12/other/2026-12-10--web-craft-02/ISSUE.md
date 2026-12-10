# WEB-CRAFT-02 | Launch selection, host imports and command networking

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. No Design, packet-readiness review or task DAG. Joined to `main` with [WEB-SESSION-01](../2026-12-10--web-session-01/ISSUE.md). Not qualified. Not an architectural acceptance.

## Authority

Owner commission 2026-12-07, human-ownership frontend craftsmanship, against integration target `main`. Planner-observed baseline `eca77533e2bd458b2e780db237a5b59b4d68d7c3` is an ancestor of the branch base. Ordinary construction stays paused. This Change does not alter OwnerScope, query ordering, refusal watermarks, HTTP transport, recovery storage, SSE, polling, financial or authorization semantics, or backend and domain packages.

## Baseline and custody

| Item               | Value                                             |
| ------------------ | ------------------------------------------------- |
| Branch base        | `main` `c333f679e2bd458b2e780db237a5b59b4d68d7c3` |
| Branch             | `change/web-craft-02-frontend-craft`              |
| Worktree           | `/home/dskul/projects/offscreen-rpg-web-craft-02` |
| Integration target | `main`, joined with WEB-SESSION-01                |
| Primary checkout   | Left on `main`. Not switched.                     |

`change/w6-09-first-story-web` at `a3dd7ba57` has no diff against this base in `new-story-screen.tsx`, `use-command.ts` or `use-launch.ts`, and its selected task is none. Its later write set still names the creation screen, `use-launch.ts` and `use-command.ts`. UI-D01 worktrees had no uncommitted edit to `stack-web.md`. WEB-CRAFT-01 already owns the seven conventions landed on this base; this Change adds the new sentences in those same sections.

## Scope

**A. Done.** `selectionForLaunch` in `packages/web/stories/src/screens/new-story-screen.tsx` replaces the nested selection expression. A prepared experience still wins. A custom premise must be nonempty after trimming and no longer than 24,000 UTF-16 units, and the selection keeps the original text. A Storyteller pin is still required. Reference editions, template and experience pins, creative settings, the inspection opt-in, opening policy, quote identity and edit invalidation are unchanged. Local input stays in React state. The quote and launch stay on TanStack Query.

**B. Done.** Authenticated route files import `apps/web/src/server` through the existing `@/*` alias. Package imports stay on declared exports. `apps/web/tsconfig.json` is unchanged. `apps/web/instrumentation.ts` is not a route file and still uses its own relative import.

**C. Done.** `submit` and `check` in `packages/web/story-play/src/use-command.ts` set `networkMode: 'always'` and `retry: false`. `useLaunch` already did. OwnerScope defaults and ordinary query networking are unchanged. Command ids, fresh quotes, recovery pointers, refusal classification, the one status read, cache refresh and backend authority are unchanged.

**D. Done.** `.agents/rules/stack-web.md` states the host alias, derived selections, guard clauses, pure helpers and explicit mutation networking in its existing route, state and review sections. These are conventions, not architecture laws. No new rules file.

## Proof

| Check                                           | Result                                                                                                                                                                       |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/stories-web` `vitest run`           | PASS, 4 files, 27 tests, including `test/launch.test.tsx`                                                                                                                    |
| `@offscreen/story-play-web` `vitest run`        | PASS, 5 files, 38 tests, including the reconnect test in `test/now-screen.test.tsx`                                                                                          |
| `tsc --noEmit` for both packages                | PASS                                                                                                                                                                         |
| Prettier and ESLint on the changed source files | PASS                                                                                                                                                                         |
| `@offscreen/web` `next typegen && tsc --noEmit` | Route alias resolves. One error remains in unchanged `packages/web/story-workbench/src/live/use-dev-events.ts` (`preview-unavailable` compared with a narrower event union). |

On `change/web-session-01` over WEB-HTTP-01: web package typecheck and tests and `next build` PASS. Browser, infrastructure and provider calls NOT RUN.

## Acceptance

Independent focused review ran with the WEB-SESSION-01 diff: no Critical or High finding. W6-09 should take this revision before editing the creation screen or `use-command.ts`.
