# DEV-07E-02C3 | Story Play nonblocking preview and read settlement safety

**State: Done at source scope (2026-12-09).** Accepted candidate `a8fa5eec8` (L01-corrected after review of `b86dbbe95`; implementation `43ac7037b`). Squash-joined to `main` at `a4f4215389618225c2e024f6406a2ff65910eaa2`. Compact direct Change. Final batch of DEV-07E-02C Story Play typed-rule corrections from the DEV-07E-01 inventory. No Design, packet-readiness review or task DAG.

## Authority

Owner commission 2026-12-09, integration target `main`. Planner-inspected baseline `9c85d902b9db7c4d05cd199f6935cb22a8e0f8bf`. DEV-07E-02C1 and DEV-07E-02C2 accepted and integrated. Main at independent review `abdf4866131bdd40c413783042dbf73d96866867` (OBS-03 joined); C3 delta reconciled without displacing OBS-03 `generate-step.ts` / `execution-activities.test.ts` behavior.

## Baseline and custody

| Item               | Value                                                                          |
| ------------------ | ------------------------------------------------------------------------------ |
| Baseline           | `9c85d902b9db7c4d05cd199f6935cb22a8e0f8bf`                                     |
| Dedicated worktree | `/home/dskul/projects/offscreen-rpg-dev-07e-02c` (retired after join)          |
| Branch             | `change/DEV-07E-02C3-story-play-preview-read-safety`                           |
| Integration target | `main`                                                                         |
| Primary checkout   | Untouched; dirty on `change/DEV-07E-02C2-story-play-exhaustive-state-mappings` |

## Scope

| File                                                                 | Correction                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `packages/domain/story-play/src/writing/steps/generate-step.ts`      | Contain preview `drain()` rejection; never await                 |
| `packages/domain/story-play/src/writing/tool-effects/settle-read.ts` | Replace internal abort `Symbol` with identity-preserving `Error` |

Regression witnesses: `execution-activities.test.ts`, `working-tools.test.ts`. No Models, schema, maintained ESLint config, manifest or CI edits.

## Independent review (candidate `b86dbbe953c351e88db8d2ef26a9b7cbf364d7b4`)

ChatGPT focused independent diff review 2026-12-09: **ACCEPT WITH MINOR CORRECTION.** Critical **0**, High **0**, Medium **0**, Low **1**. Both production corrections accepted without changes.

| ID  | Finding                                                                                            | Resolution                                                                                             |
| --- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| L01 | Pending preview publisher test lacks explicit native Node timeout while using mocked `setTimeout`. | `{ timeout: 5000 }` on that test only; retain mock timers, deferred publisher, assertions and cleanup. |

## Candidates

| Revision    | Role                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| `43ac7037b` | Implementation commit (production + tests).                                                            |
| `b86dbbe95` | Published candidate tip reviewed by ChatGPT.                                                           |
| `a8fa5eec8` | L01-corrected rebased candidate accepted for join (includes OBS-03-compatible reconciliation on main). |

## Proof

| Check                                                                                                                      | Result                                                                 |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm --filter @offscreen/story-play^... build` (workspace prerequisites)                                                  | PASS                                                                   |
| `pnpm --filter @offscreen/story-play typecheck`                                                                            | PASS                                                                   |
| Initial candidate `build/test/unit/execution-activities.test.js` + `working-tools.test.js` (**59** tests)                  | PASS (pre-OBS-03 joined tree on branch base)                           |
| Rebasing candidate — same files (**74** tests: **50** + **24**)                                                            | PASS (OBS-03 step-facts / activity witnesses retained)                 |
| Prettier on changed production and test paths and CHANGE                                                                   | PASS                                                                   |
| Maintained `eslint.config.mjs` on changed production and test paths                                                        | PASS                                                                   |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on two production files                                                    | **0** findings (five selected typed rules); no parser/project failures |
| Joined-tree — typecheck, execution-activities **50** + working-tools **24** (**74**), five-rule eslint on production files | PASS                                                                   |

**Regression witnesses added**

- `execution-activities.test.ts`: pending preview publisher (mock timers, 5 s native timeout, deferred publish) and rejecting preview publisher do not block proposals or settlement evidence.
- `working-tools.test.ts`: pre-aborted read asserts `recoverable` without served observations; late abort at `base_class` query after content insert (two transactions, one recoverable row); late abort with authority denied at recovery fence (`AuthorityDenied`, no rows); uncertain commit with same abort message but distinct `Error` identity (one transaction, rethrown).

**NOT RUN:** full `@offscreen/story-play` unit suite, integration tests, CI, permanent typed-rule activation.
