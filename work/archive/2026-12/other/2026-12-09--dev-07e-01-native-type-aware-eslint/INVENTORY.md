# DEV-07E-01 | Additional typed-rule finding inventory

Production scopes only (`src/` trees). Standard = `eslint.config.mjs`. Typed = selected five rules + `projectService`.

## Additional findings (five selected rules)

### @typescript-eslint/no-floating-promises (11)

- `apps/api/src/bootstrap/story-runtime.ts:85` — `  void previewSubscriber?.connect().catch(report);`
- `apps/api/src/modules/dev-stories/dev-events.controller.ts:52` — `    void (async () => {`
- `apps/api/src/modules/story-play/events.controller.ts:58` — `    void (async () => {`
- `apps/worker/src/health.ts:22` — `    void (async () => {`
- `packages/ai/models/src/execution/stream-guard.ts:158` — `    void cancelSource(error)?.catch(() => undefined);`
- `packages/ai/models/src/execution/transport.ts:137` — `          void response.body?.cancel().catch(() => undefined);`
- `packages/domain/story-play/src/inspection/live/stream.ts:420` — `    timer = setInterval(() => void heartbeat(), DEV_STREAM_LIMITS.heartbeatMs);`
- `packages/domain/story-play/src/progress/player-stream.ts:164` — `      void pump();`
- `packages/domain/story-play/src/progress/player-stream.ts:176` — `    void pump();`
- `packages/domain/story-play/src/progress/player-stream.ts:179` — `  void pump();`
- `packages/domain/story-play/src/writing/steps/generate-step.ts:528` — `      void preview?.drain();`

### @typescript-eslint/only-throw-error (2)

- `packages/ai/models/src/execution/step-invoker.ts:348` — `          throw errors[0] ?? new Error('wire not captured');`
- `packages/domain/story-play/src/writing/tool-effects/settle-read.ts:130` — `      throw ABORTED;`

### @typescript-eslint/switch-exhaustiveness-check (3)

- `packages/domain/story-play/src/commands/intent.ts:45` — `  switch (typeof value) {`
- `packages/domain/story-play/src/progress/player-phase.ts:59` — `  switch (state.status) {`
- `packages/domain/story-play/src/workspace/file-errors.ts:72` — `  switch (contentFailureClass(error)) {`

## Preset audit sample (strictTypeChecked + stylisticTypeChecked)

| Rule                                                        | Count |
| ----------------------------------------------------------- | ----: |
| `@typescript-eslint/no-non-null-assertion`                  |    49 |
| `@typescript-eslint/no-unnecessary-condition`               |    32 |
| `@typescript-eslint/no-confusing-void-expression`           |    31 |
| `@typescript-eslint/prefer-optional-chain`                  |    30 |
| `@typescript-eslint/consistent-type-definitions`            |    28 |
| `@typescript-eslint/restrict-template-expressions`          |    21 |
| `@typescript-eslint/require-await`                          |    20 |
| `@typescript-eslint/no-unnecessary-type-assertion`          |    18 |
| `@typescript-eslint/dot-notation`                           |    18 |
| `@typescript-eslint/no-unnecessary-type-conversion`         |    17 |
| `@typescript-eslint/no-extraneous-class`                    |    10 |
| `@typescript-eslint/no-empty-function`                      |     7 |
| `@typescript-eslint/no-meaningless-void-operator`           |     6 |
| `@typescript-eslint/no-unused-vars`                         |     6 |
| `(parser)`                                                  |     4 |
| `@typescript-eslint/no-unsafe-argument`                     |     3 |
| `@typescript-eslint/no-unsafe-assignment`                   |     3 |
| `@typescript-eslint/consistent-indexed-object-style`        |     3 |
| `@typescript-eslint/non-nullable-type-assertion-style`      |     3 |
| `@typescript-eslint/no-unnecessary-boolean-literal-compare` |     2 |
| `@typescript-eslint/no-deprecated`                          |     2 |
| `@typescript-eslint/only-throw-error`                       |     2 |
| `@typescript-eslint/no-unnecessary-type-parameters`         |     2 |
| `preserve-caught-error`                                     |     1 |
| `@typescript-eslint/no-dynamic-delete`                      |     1 |
| `@typescript-eslint/unbound-method`                         |     1 |
| `@typescript-eslint/no-redundant-type-constituents`         |     1 |
| `@typescript-eslint/restrict-plus-operands`                 |     1 |
| `@typescript-eslint/no-unsafe-member-access`                |     1 |
| `@typescript-eslint/no-invalid-void-type`                   |     1 |
| `@typescript-eslint/no-duplicate-type-constituents`         |     1 |
| `@typescript-eslint/prefer-nullish-coalescing`              |     1 |
| `@typescript-eslint/no-unsafe-enum-comparison`              |     1 |
| `@typescript-eslint/no-misused-spread`                      |     1 |

Full preset rows: see `PRESET-FINDINGS.json`.

## Standard findings in scoped production source

| Rule                                         | Count |
| -------------------------------------------- | ----: |
| `@typescript-eslint/no-unused-vars`          |     6 |
| `@typescript-eslint/consistent-type-imports` |     5 |
| `(parser)`                                   |     3 |
| `preserve-caught-error`                      |     1 |
