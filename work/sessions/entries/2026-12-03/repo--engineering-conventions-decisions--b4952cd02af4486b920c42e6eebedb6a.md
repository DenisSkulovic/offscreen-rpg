# Repository engineering | Conventions renewal owner decisions

2026-12-03 Europe/Vilnius. Follows [conventions renewal](repo--engineering-conventions--6b0d3e2a9c4f4e1b8a7d5c3f2e1a9b04.md) at `f8903f13b`.

**Owner direction:** "I accept everything that is conventional and mainstream. I dont have an opinion, the industry does." Applied to all seven open recommendations of the prior entry.

| #   | Decision (Agreed)                                                                                                                                                                                         | Applied in                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Tailwind CSS v4 + shadcn/ui on Base UI in `packages/web/design-system`                                                                                                                                    | `stack-web.md` (no longer proposed; installed by the first screen Change)                                                       |
| 2   | TanStack Query v5 for interactive client server-state                                                                                                                                                     | `stack-web.md`                                                                                                                  |
| 3   | RFC 9457 Problem Details as the API error model                                                                                                                                                           | `stack-server.md`                                                                                                               |
| 4   | Retire `@offscreen/cache` and the Redis platform until a feature needs them                                                                                                                               | `stack-data.md`, `docs/technical/platform/persistence-and-caching.md` note; retirement itself is a separate Change, not started |
| 5   | Worker "same image for every role" becomes a default; "worker never owns business logic" stays binding                                                                                                    | `architecture-boundaries.md` worker section                                                                                     |
| 6   | Keep capability `-web` packages (with route-level composition)                                                                                                                                            | no change                                                                                                                       |
| 7   | One small lint-cleanup Change: delete dead package blocks, retire stale `/api/web/v1` rule, add type-aware `recommendedTypeChecked` + `switch-exhaustiveness-check`, extend web rules to `packages/web/*` | recommended next Change, not started                                                                                            |

**Not authorized by this decision:** installing dependencies now, deleting the cache package or Redis platform, or editing the nine foundation designs. Runtime NOT RUN.

**Next handoff:** the cache/Redis retirement and the lint cleanup are the two executable follow-ups; both are small and independent.
