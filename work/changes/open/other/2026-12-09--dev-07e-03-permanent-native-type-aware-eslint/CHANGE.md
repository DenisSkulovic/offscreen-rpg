# DEV-07E-03 | Permanent native type-aware ESLint enforcement

**State: Candidate — acceptance pending.** Accepted candidate `f37829bed` (evidence glob correction) on branch `change/DEV-07E-03-permanent-native-type-aware-eslint`. Compact direct Change. Configuration-only activation of the five [DEV-07E-01](../../archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/CHANGE.md) selected rules on bounded backend production `src/` scopes. No source fixes, no CI, no preset adoption (`strictTypeChecked` / `stylisticTypeChecked` remain out of scope).

## Custody

| Field | Value |
| --- | --- |
| Integration target | `main` |
| Planner baseline | `5fd486a40bcbe2a140008461529abe91991c193d` |
| Branch | `change/DEV-07E-03-permanent-native-type-aware-eslint` |
| Worktree | `/home/dskul/projects/offscreen-rpg-dev-07e-03-typed-eslint` |
| Primary checkout | Untouched (`change/ordinary-gameplay-usage-lane-coexistence`, unrelated dirty tree) |

Prior DEV-07E-02A/B/C1/C2/C3 corrections are integrated on main; this Change assumes zero remaining five-rule production findings before activation.

## Maintained changes

| Path | Change |
| --- | --- |
| [eslint.config.mjs](../../../../eslint.config.mjs) | Named flat block `offscreen/backend-type-aware` immediately after mandatory `curly` braces; native `projectService` + five selected rules at `error` |
| [package.json](../../../../package.json) | New `lint:typed` script (scoped globs, maintained config, `--max-warnings 0`) |

No dependency or lockfile edits. No second ESLint config file.

## Permanent coverage

Production `src/` only (244 linted files at qualification):

- `packages/ai/models/src/**/*.ts`
- `packages/commerce/usage/src/**/*.ts`
- `packages/domain/story-play/src/**/*.ts`
- `apps/api/src/**/*.ts`
- `apps/worker/src/**/*.ts`

**Excluded (unchanged):** package tests, integration harnesses outside `src/`, all `apps/web` and `packages/web` production code, repository-wide `lint` / `lint:quality`, frontend typed presets, CI enforcement.

**Command:** `pnpm lint:typed` — uses root [eslint.config.mjs](../../../../eslint.config.mjs), not the archived qualification overlay.

## Pre-activation fresh qualification (stop condition)

Run on baseline `5fd486a4` before config edits. Build: `pnpm turbo run build --filter=@offscreen/api... --filter=@offscreen/worker... --filter=@offscreen/models... --filter=@offscreen/usage... --filter=@offscreen/story-play...` (PASS).

| Mode | Config | Exit | Files | Errors | Warnings | Fatals | Five-rule findings | Peak RSS | Wall |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Standard | `eslint.config.mjs` | 1 | 244 | 7 | 5 | 0 | **0** | ~1.8 GiB | ~11.0 s |
| Typed selected | archived `eslint.qualify-selected.config.mjs` | 1 | 244 | 7 | 5 | 0 | **0** | ~1.8 GiB | ~11.0 s |

**Stop condition:** PASS — no new five-rule violations and no project-service failures.

Standard-rule debt on scopes (not blocking activation): `no-unused-vars` (4), `consistent-type-imports` (3), `preserve-caught-error` (1). Typed overlay drops the three Nest `consistent-type-imports` false positives under `projectService` (same reconciliation as DEV-07E-01).

Machine detail: [evidence/BASELINE-RECEIPT.json](./evidence/BASELINE-RECEIPT.json), raw JSON under [evidence/](./evidence/).

## Post-activation qualification

| Check | Result |
| --- | --- |
| Five selected rules on scoped production `src/` | **0** findings (maintained config JSON + `lint:typed` human output) |
| Project-service / parser fatals | **0** |
| `pnpm lint:typed` | **exit 1** — residual **standard** debt (7 errors, 5 warnings); not five-rule violations |
| `pnpm lint:web` before activation | **exit 0** (~617 MiB peak, ~2.7 s) |
| `pnpm lint:web` after activation | **exit 0** (~1.0 GiB peak, ~5.6 s) |
| Full repository `lint` / tests / live stack | **NOT RUN** (configuration-only) |

### Residual `lint:typed` debt (standard rules + unused disables)

| Rule / kind | Count | Notes |
| --- | ---: | --- |
| `@typescript-eslint/no-unused-vars` | 6 | models `stream-guard.ts`; story-play `local-live-funding.ts`, `route-policy.ts`, `settle.ts` |
| `preserve-caught-error` | 1 | `apps/api/src/bootstrap/story-runtime.ts` |
| Unused `eslint-disable` (warnings) | 5 | Legacy `consistent-type-imports` / `no-non-null-assertion` directives that type-aware API modules no longer trigger |

`--max-warnings 0` treats the five unused-disable warnings as failing exit even though selected rules are clean.

## Effective configuration proof

[evidence/PRINT-CONFIG-PROOF.json](./evidence/PRINT-CONFIG-PROOF.json): representative in-scope files show all five rules at severity `2`, `no-floating-promises` options `{ ignoreVoid: false, checkThenables: true }`, `projectService: true`, `tsconfigRootDir` at repository root. Story Play unit test and `apps/web` panel omit typed rules and `projectService`.

Inline suppressions targeting the five selected rules in scoped production `src/`: **none** (repository search at activation).

## Native witness proof (maintained config)

Temporary specimens under `packages/ai/models/src/dev-07e-03-witness/` during proof only; removed before commit. Canonical sources preserved under [evidence/witness-sources/](./evidence/witness-sources/).

| Case | Expected | Rule |
| --- | --- | --- |
| Unhandled Promise | Fail | `no-floating-promises` |
| `void` discarded Promise | Fail | `no-floating-promises` |
| Unhandled structural thenable | Fail | `no-floating-promises` (`checkThenables`) |
| Async callback in void slot | Fail | `no-misused-promises` |
| `await` non-thenable | Fail | `await-thenable` |
| Switch with default, missing union case | Fail | `switch-exhaustiveness-check` |
| `throw` string | Fail | `only-throw-error` |
| Awaited / caught promises, exhaustive switch, `throw new Error` | Pass | — |

**PASS** — [evidence/WITNESS-PROOF.json](./evidence/WITNESS-PROOF.json).

## Runtime cost (scoped production `src/`)

| Phase | Approx. peak RSS | Approx. wall |
| --- | ---: | ---: |
| Pre typed-overlay qualification | ~1.6 GiB | ~9.4 s |
| Post `lint:typed` (maintained config + typed block) | ~1.8 GiB | ~11.5 s |
| `lint:web` after activation | ~1.0 GiB | ~5.6 s |

Sequential execution used for heavy ESLint runs.

## Out of scope

CI gate for `lint:typed`; `strictTypeChecked` / `stylisticTypeChecked`; test-file typed lint; repairing residual standard-rule debt; [AGENT-RESILIENT-ENGINEERING](../../../designs/) dossier edits (post-acceptance milestone).

## Proof summary

| Check | Result |
| --- | --- |
| Fresh pre-activation five-rule / project-service gate | PASS |
| Permanent `offscreen/backend-type-aware` block + `lint:typed` | Implemented |
| `--print-config` and witnesses | PASS ([evidence](./evidence/)) |
| Maintained production `src/` tree after witnesses | No temporary specimens |
| Unrelated primary checkout | Untouched |

## Next step

ChatGPT focused independent diff review before join to `main`.