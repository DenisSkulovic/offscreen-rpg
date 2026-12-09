# DEV-07E-02C3 | Story Play nonblocking preview and read settlement safety

**State: Candidate published (awaiting independent diff review).** Compact direct Change. Final batch of DEV-07E-02C Story Play typed-rule corrections from the DEV-07E-01 inventory. No Design, packet-readiness review or task DAG.

## Authority

Owner commission 2026-12-09, integration target `main`. Planner-inspected baseline `9c85d902b9db7c4d05cd199f6935cb22a8e0f8bf`. DEV-07E-02C1 and DEV-07E-02C2 accepted and integrated.

## Baseline and custody

| Item               | Value                                                                          |
| ------------------ | ------------------------------------------------------------------------------ |
| Baseline           | `9c85d902b9db7c4d05cd199f6935cb22a8e0f8bf`                                     |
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
