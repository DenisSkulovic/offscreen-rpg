# DEV-07E-04 | Green scoped production lint

**State: Done at source scope (2026-12-09).** Compact direct Change. Integration target `main`. Planner baseline `8a64aa3cd57287ed178ee218cc35aada565eefef`; worktree created from refreshed `origin/main` at `ca14bf4f0cc6e29923ceb4b4e54b665127ad8bd9`. Primary checkout `change/story-play-dual-execution-mode` untouched.

## Custody

| Item                | Value                                                                        |
| ------------------- | ---------------------------------------------------------------------------- |
| Branch              | `change/DEV-07E-04-green-scoped-production-lint`                             |
| Worktree            | `/home/dskul/projects/offscreen-rpg-dev-07e-04-green-scoped-production-lint` |
| Candidate base      | `ca14bf4f0cc6e29923ceb4b4e54b665127ad8bd9`                                   |
| Published candidate | `fcc150fd952ebbbd0b8f7fdafae2ce97043236c7`                                   |
| Integration head    | `f266002f7d8ea6aafa3c92580269fb7355a8fe99` (archive + L01 before squash)     |
| Review baseline     | `ca14bf4f0cc6e29923ceb4b4e54b665127ad8bd9`                                   |
| Joined `main`       | `fa4a4d489822a8872d72db43c7bd338c6fc84797` (squash)                          |

## Review

ChatGPT independent diff review of published candidate `fcc150fd952ebbbd0b8f7fdafae2ce97043236c7` against baseline `ca14bf4f0cc6e29923ceb4b4e54b665127ad8bd9`: **ACCEPT WITH MINOR CORRECTIONS**. Critical **0**, High **0**, Medium **0**, Low **2**. All production changes accepted without modification.

**L01 (direct resource-acquisition witness):** `apps/api/test/events-missing-response.test.mjs` instruments `createStreamLimits().acquire`, replaces the `execute` stub with a `transaction` stub, and asserts **0** acquire and **0** subscribe calls after `RefusalError('unavailable')`.

**L02:** this CHANGE record committed on the integration branch (candidate omitted it).

## Baseline (`pnpm lint:typed`, maintained five production globs)

Measured on worktree base **before** source edits. Linted files **245**. Exit **1**. **8** errors, **5** warnings, **0** fatal/parser/project-service failures.

Raw JSON: [evidence/pre-lint-typed.json](evidence/pre-lint-typed.json).

| #     | File                                                                | Rule / kind                                                                   |
| ----- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1     | `apps/api/src/bootstrap/story-runtime.ts:48`                        | `preserve-caught-error`                                                       |
| 2     | `packages/ai/models/src/execution/stream-guard.ts:196`              | `no-unused-vars` (`_delta`)                                                   |
| 3     | `packages/domain/story-play/src/commands/continue-opening.ts:22`    | `no-unused-vars` (`LivePermissionBinding`)                                    |
| 4     | `packages/domain/story-play/src/execution/local-live-funding.ts:22` | `no-unused-vars` (`missionKind` type-only)                                    |
| 5–6   | `packages/domain/story-play/src/writing/route-policy.ts:214`        | `no-unused-vars` (`_caps`, `_transport`)                                      |
| 7–8   | `packages/domain/story-play/src/writing/steps/settle.ts:337`        | `no-unused-vars` (`_erasurePending`, `_financialDisposition`)                 |
| W1–W5 | Four API controllers + `events.controller.ts`                       | unused `eslint-disable` (`consistent-type-imports` / `no-non-null-assertion`) |

**Archived vs fresh count:** [DEV-07E-03](../2026-12-09--dev-07e-03-permanent-native-type-aware-eslint/ISSUE.md) join receipt reported **7** errors and **5** warnings on residual standard debt. Fresh DEV-07E-04 baseline on `ca14bf4f` reports **8** errors: the additional row is `continue-opening.ts` unused `LivePermissionBinding` (planner-inspected; concurrent opening-authority work removed the last usage).

## Corrections (authorized scope only)

1. `stream-guard.ts` — early `const { delta, ...rest }` in text-delta branch; two new unit witnesses.
2. `local-live-funding.ts` — `LiveMissionKind` from `LiveSpendingPermission['missionKind']`; private `missionKind` enum removed.
3. `route-policy.ts` — scripted digest uses `route.*` fields directly.
4. `settle.ts` — `recordEffectId` observe callback arity trimmed.
5. `continue-opening.ts` — obsolete type-only import removed.
6. `story-runtime.ts` — direct `composeStoryPlayAuthority` destructure (no symptom rethrow).
7. Four API controllers — obsolete `consistent-type-imports` disables removed; runtime DI imports retained.
8. `events.controller.ts` — refuse when `request.res` missing before `openPlayerStream`; `events-missing-response.test.mjs` witness (L01-corrected).

## Proof

| Check                                                                                                            | Result                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/models` / `@offscreen/story-play` / `@offscreen/api` typecheck                                       | PASS (integration receipt)                                                                                                                                                                                        |
| Models `stream-guard.test.mjs`                                                                                   | **17** pass                                                                                                                                                                                                       |
| Story Play focused unit files (`local-live-funding`, `usage-binding`, `steps`, `commands`, `admission`)          | **70** pass                                                                                                                                                                                                       |
| API (`synthetic-funding`, `story-routes`, `dev-stories`, `telemetry-startup-failure`, `events-missing-response`) | **26** pass                                                                                                                                                                                                       |
| `pnpm lint:typed`                                                                                                | exit **0**; **245** files; **0** errors, **0** warnings, **0** fatals; **5** pre-existing `suppressedMessages` unchanged ([join JSON](evidence/join-lint-typed.json), [post JSON](evidence/post-lint-typed.json)) |
| `pnpm lint:web`                                                                                                  | exit **0**                                                                                                                                                                                                        |
| ESLint config / lockfile / CI                                                                                    | unchanged                                                                                                                                                                                                         |

**Limits:** provider-free harnesses only; no live stack, paid providers, or DB integration beyond existing unit/API tests.

## Changed paths

- `packages/ai/models/src/execution/stream-guard.ts`
- `packages/ai/models/test/unit/stream-guard.test.mjs`
- `packages/domain/story-play/src/execution/local-live-funding.ts`
- `packages/domain/story-play/src/writing/route-policy.ts`
- `packages/domain/story-play/src/writing/steps/settle.ts`
- `packages/domain/story-play/src/commands/continue-opening.ts`
- `apps/api/src/bootstrap/story-runtime.ts`
- `apps/api/src/modules/story-play/events.controller.ts`
- `apps/api/src/modules/story-play/commands.controller.ts`
- `apps/api/src/modules/story-play/quotes.controller.ts`
- `apps/api/src/modules/dev-stories/dev-events.controller.ts`
- `apps/api/test/events-missing-response.test.mjs`
