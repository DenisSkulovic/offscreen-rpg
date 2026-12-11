# DEV-07E-02A | Async-safety lint corrections (API + Worker)

**Done at source scope.** Candidate `c0729085c1dbc3eb87122cba117a42ca605d8428` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `b7f44a00fc13d7cece388d95f38bec1dbc9c34b2`. Four scoped `@typescript-eslint/no-floating-promises` findings from [DEV-07E-01](../../../archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/ISSUE.md). Base `origin/main` after DEV-07E-01 publish (`fc509e737`).

## Scope

| Site                                                                     | Correction                                                                                                                                                                                |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/bootstrap/story-runtime.ts`                                | Explicit `previewSubscriber` guard before fire-and-forget `connect().catch`                                                                                                               |
| `apps/api/src/modules/dev-stories/dev-events.controller.ts` `messages()` | Terminal `.catch` closes stream and completes subscriber without leaking errors on SSE                                                                                                    |
| `apps/api/src/modules/story-play/events.controller.ts` `messages()`      | Same safe completion path                                                                                                                                                                 |
| `apps/worker/src/health.ts` `listenHealth()`                             | Terminal `.catch`; `finish()` no-ops on ended/destroyed responses, destroys incomplete header-sent responses, and terminates safely on `writeHead`/`end` failures without a second header |

No Nest DI import changes, no permanent typed-rule activation, no new shared streaming abstraction.

## Proof

| Check                                                                       | Result                                                                                           |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on production `src/` scopes | **14** errors, **0** warnings, **0** fatals; API+Worker **`no-floating-promises` 0** (was **4**) |
| Maintained `eslint.config.mjs` on same scopes                               | **8** errors, **0** warnings (no new findings on touched files)                                  |
| `pnpm exec tsc -p apps/api/tsconfig.json --noEmit`                          | PASS                                                                                             |
| `pnpm exec tsc -p apps/worker/tsconfig.json --noEmit`                       | PASS                                                                                             |
| `pnpm --filter @offscreen/api test`                                         | **123** pass (joined tree after turbo build)                                                     |
| `pnpm --filter @offscreen/worker test`                                      | **25** pass (readiness-probe rejection + `writeHead` failure termination)                        |
| Five-rule `eslint.qualify-selected.config.mjs` on `apps/worker/src/**/*.ts` | PASS (no new findings)                                                                           |
| Maintained ESLint on `apps/worker/src/health.ts`                            | PASS                                                                                             |
| `pnpm lint:web`                                                             | PASS                                                                                             |
| Prettier on changed paths                                                   | PASS                                                                                             |

**ChatGPT review:** candidate `7ba144fd1` accepted Redis and SSE corrections; candidate `c0729085c` accepted hardened `finish()` and `writeHead` failure coverage in `start.test.mjs` (no production test hooks).
