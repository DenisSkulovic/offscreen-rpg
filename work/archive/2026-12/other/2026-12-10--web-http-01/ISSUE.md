# WEB-HTTP-01 | Shared frontend HTTP transport

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. No Design, packet-readiness review or task DAG. The owner directed the join to `main` on 2026-12-07. No independent review preceded that join; a later lighter pass ran with [WEB-SESSION-01](../2026-12-10--web-session-01/ISSUE.md), which also closed a `%2F` gap in the `/api/` path guard. Not qualified. Not an architectural acceptance.

## Authority

Owner commission 2026-12-07, human-ownership renewal of the shared frontend HTTP transport, against integration target `main`. Planner-observed baseline `c0cb526245618ad8d4ec00af9dca0a3abedb0af1` is the branch base. The selected architecture, ownership, transport behavior and migration order in that commission are the implementation contract. Technology selection was not reopened.

## Baseline and custody

| Item               | Value                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch base        | `origin/main` `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`                                                                                    |
| Branch             | `change/web-http-01-shared-transport`                                                                                                       |
| Worktree           | `/home/dskul/projects/offscreen-rpg-web-http-01`                                                                                            |
| Integration target | `main`, owner-directed squash. Independent review was not performed.                                                                        |
| Primary checkout   | Left on local `main`. Not switched. Local `main` was behind `origin/main` at branch time.                                                   |
| Execution          | One Grok 4.7 context. The Cursor model-budget policy prefers Composer 2.5 Standard for this construction; that preference was not followed. |

`change/web-craft-02-frontend-craft` (`7e3d7b5f2`, worktree `/home/dskul/projects/offscreen-rpg-web-craft-02`) is one commit ahead of this base and is not on `main`. It also edits `packages/web/story-play/src/use-command.ts`, `packages/web/story-play/test/now-screen.test.tsx`, `packages/web/stories/src/screens/new-story-screen.tsx` and `.agents/rules/stack-web.md`. This Change includes that branch's `networkMode: 'always'` and `retry: false` on paid mutations, a reconnect test that does not replay a command, and the newer stack-web sentences so a later join does not drop them. App route files owned by WEB-CRAFT-02 were not edited. If WEB-CRAFT-02 joins first, those four files will conflict; the result must keep both the reconnect correction and this transport.

## Scope

`@offscreen/web-http` at `packages/web/http` owns native Fetch, owner and content headers, deadlines, cancellation through body consumption, JSON decoding, caller-supplied parsers and structured HTTP errors. Browser `requestJson` is same-origin `/api/` only. `@offscreen/web-http/server` is `server-only` and uses the same executor with an explicit origin and cookie.

Stories, Library, Story Play and Story Workbench now call that transport. Endpoint construction, schemas, query keys, cache policy, retry and financial recovery stay feature-owned. Expected status and schema must both match. Definitive pre-admission refusal uses the existing code membership with the canonical HTTP status. `StoriesRequestError`, `ArchiveRequestError`, `WorkbenchRequestError` and the Story Play-local `ApiError` are removed.

Unchanged: backend controllers, AuthN `/api/me`, Better Auth, the Workbench capabilities gate and SSE.

## Footprint

Query modules, production lines: Stories 286 → 233, Library 200 → 168, Workbench 121 → 88, Story Play 374 → 355. Shared transport production source is 359 lines (`request.ts` 354, browser entry 1, server entry 4) plus `request.test.ts` 412. Dependency addition is `@offscreen/web-http: workspace:*` in the four feature packages and `server-only` 0.0.1 on the new package. No dependency version upgrades. `pnpm-lock.yaml` was updated with `pnpm install --offline --ignore-scripts --no-frozen-lockfile`.

## Proof

Observed in this worktree after the final formatting pass:

| Check                                                                       | Result                         |
| --------------------------------------------------------------------------- | ------------------------------ |
| `@offscreen/web-http` test                                                  | 12/12 PASS                     |
| `@offscreen/web-http` typecheck                                             | PASS                           |
| `@offscreen/stories-web` test                                               | 32/32 PASS                     |
| `@offscreen/stories-web` typecheck                                          | PASS                           |
| `@offscreen/story-play-web` test                                            | 42/42 PASS                     |
| `@offscreen/story-play-web` typecheck                                       | PASS                           |
| `@offscreen/library-web` test                                               | 4/4 PASS                       |
| `@offscreen/library-web` typecheck                                          | PASS                           |
| `@offscreen/story-workbench-web` test                                       | 3/3 PASS                       |
| `@offscreen/story-workbench-web` typecheck                                  | PASS                           |
| `pnpm lint:deps:test`                                                       | 33/33 PASS                     |
| `pnpm lint:web:negatives`                                                   | 228 production-rule cases PASS |
| `apps/web` `api-internal-url.test.ts`                                       | 41/41 PASS                     |
| Prettier and `eslint.quality.config.mjs` on the 22 changed TypeScript files | PASS                           |

`pnpm repo:code-quality:changed` itself exits because this environment's `npm_execpath` is a native pnpm binary and the script launches it with Node. The Prettier and quality ESLint commands that script would run were executed directly against the same file list, using local ref `implementation/wave-vi-first-playable` (same SHA as the branch base) so the four already-landed commits absent from stale local `main` were not included.

No pre-existing feature-suite failure was observed after restoring gitignored package `dist` from the Turbo cache. Fixture corrections: `hold_not_permitted` is HTTP 403; the server-loader owner-mismatch witness is a canonical Problem Details body, with an incomplete body as the negative; the home retry witness uses a valid 503 problem document; Story Play `accepted()` returns 202.

Next production build and import-closure witness: NOT RUN. Heavy full-stack, browser acceptance, infrastructure and paid calls: NOT RUN.

## Acceptance

The owner directed this join without a separate independent review. The Next production build passed on `change/web-session-01`. No qualification, deployment or architectural acceptance is claimed.
