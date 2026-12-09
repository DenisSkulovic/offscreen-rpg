# DEV-07E-02B | Models typed-rule corrections (floating promises + only-throw-error)

**State: Done at source scope (2026-12-09).** Candidate `d6913b8f3` independently accepted by ChatGPT and squash-joined to `main` at `cb5c14885`; Models unit **143** and step-invoker **19** tests re-run on the joined source, PASS. No permanent typed-rule activation. Three scoped findings from [DEV-07E-01](../2026-12-09--dev-07e-01-native-type-aware-eslint/CHANGE.md). Base `origin/main` at `1c897890e` after DEV-07E-02A join.

## Scope

| Site                                                                              | Correction                                                                                                                                           |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/ai/models/src/execution/stream-guard.ts` `createStreamGuard()` `halt()` | Explicit local Promise for `cancelSource(error)`; call once; attach `.catch` only when a Promise is returned                                         |
| `packages/ai/models/src/execution/transport.ts` redirect refusal                  | `response.body !== null` guard before `cancel().catch()`                                                                                             |
| `packages/ai/models/src/execution/step-invoker.ts` `prepareWire()`                | Normalize `only-throw-error`: rethrow Error instances; `wire not captured` for null/undefined; `new Error('wire not captured', { cause })` otherwise |

No permanent typed-rule activation, no new shared helpers, no provider calls.

## Proof

| Check                                                                               | Result                                                                                                                                   |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on `packages/ai/models/src/**/*.ts` | **1** error (**0** `no-floating-promises`, **0** `only-throw-error` on scoped sites; pre-existing `no-unused-vars` on `stream-guard.ts`) |
| Maintained `eslint.config.mjs` on same scope                                        | **1** error (same pre-existing `no-unused-vars`; no new findings on touched files)                                                       |
| `pnpm --filter @offscreen/models` build, typecheck                                  | PASS                                                                                                                                     |
| `pnpm --filter @offscreen/models test`                                              | **143** pass (includes transport and stream-guard unit tests)                                                                            |
| `pnpm --filter @offscreen/models test:step-invoker`                                 | **19** pass (includes `prepareWire` Error identity and non-Error normalization regression)                                               |
| Prettier on changed paths                                                           | PASS                                                                                                                                     |
