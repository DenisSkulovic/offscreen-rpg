# DEV-07E-02C3 | Story Play nonblocking preview and read settlement safety

**State: Candidate published (awaiting independent diff review).** Compact direct Change. Final batch of DEV-07E-02C Story Play typed-rule corrections from the DEV-07E-01 inventory. No Design, packet-readiness review or task DAG.

## Authority

Owner commission 2026-12-09, integration target `main`. Planner-inspected baseline `9c85d902b9db7c4d05cd199f6935cb22a8e0f8bf`. DEV-07E-02C1 and DEV-07E-02C2 accepted and integrated.

## Baseline and custody

| Item               | Value                                                                          |
| ------------------ | ------------------------------------------------------------------------------ |
| Baseline           | `9c85d902b9db7c4d05cd199f6935cb22a8e0f8bf`                                     |
| Candidate          | `43ac7037b`                                                                    |
| Dedicated worktree | `/home/dskul/projects/offscreen-rpg-dev-07e-02c`                               |
| Branch             | `change/DEV-07E-02C3-story-play-preview-read-safety`                           |
| Integration target | `main`                                                                         |
| Primary checkout   | Untouched; dirty on `change/DEV-07E-02C2-story-play-exhaustive-state-mappings` |

## Scope

| File                                                                 | Correction                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `packages/domain/story-play/src/writing/steps/generate-step.ts`      | Contain preview `drain()` rejection; never await                 |
| `packages/domain/story-play/src/writing/tool-effects/settle-read.ts` | Replace internal abort `Symbol` with identity-preserving `Error` |

Regression witnesses: `execution-activities.test.ts`, `working-tools.test.ts`. No Models, schema, maintained ESLint config, manifest or CI edits.

## Planned impact

| Path                                                                                           | Action |
| ---------------------------------------------------------------------------------------------- | ------ |
| `packages/domain/story-play/src/writing/steps/generate-step.ts`                                | MODIFY |
| `packages/domain/story-play/src/writing/tool-effects/settle-read.ts`                           | MODIFY |
| `packages/domain/story-play/test/unit/execution-activities.test.ts`                            | MODIFY |
| `packages/domain/story-play/test/unit/working-tools.test.ts`                                   | MODIFY |
| `work/changes/open/monorepo-engineering/dev-07e-02c3-story-play-preview-read-safety/CHANGE.md` | CREATE |

## Proof

| Check                                                                                                     | Result                                                                 |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm --filter @offscreen/story-play^... build` (workspace prerequisites)                                 | PASS                                                                   |
| `pnpm --filter @offscreen/story-play typecheck`                                                           | PASS                                                                   |
| `build/test/unit/execution-activities.test.js` and `build/test/unit/working-tools.test.js` (59 witnesses) | PASS                                                                   |
| Prettier on changed production and test paths and CHANGE                                                  | PASS                                                                   |
| Maintained `eslint.config.mjs` on changed production and test paths                                       | PASS                                                                   |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on two production files                                   | **0** findings (five selected typed rules); no parser/project failures |

**Regression witnesses added**

- `execution-activities.test.ts`: pending preview publisher (mock timers, deferred publish) and rejecting preview publisher do not block proposals or settlement evidence.
- `working-tools.test.ts`: pre-aborted read asserts `recoverable` without served observations; late abort at `base_class` query after content insert (two transactions, one recoverable row); late abort with authority denied at recovery fence (`AuthorityDenied`, no rows); uncertain commit with same abort message but distinct `Error` identity (one transaction, rethrown).

**NOT RUN:** full `@offscreen/story-play` unit suite, integration tests, CI, independent diff review, main integration.
