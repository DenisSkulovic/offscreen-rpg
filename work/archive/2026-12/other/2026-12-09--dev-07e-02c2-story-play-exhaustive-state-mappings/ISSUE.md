# DEV-07E-02C2 | Story Play exhaustive state mappings and canonical intent narrowing

**State: Done at source scope (2026-12-09).** Accepted candidate `2de21b0d1662f22d19e38254ce8f98b7c35fa21a`. Squash-joined to `main` at `2c37a0ae0`. Compact direct Change. Second batch of DEV-07E-02C Story Play typed-rule corrections. No Design, packet-readiness review or task DAG.

## Authority

Owner commission 2026-12-09, integration target `main`. Planner-inspected baseline `b922c43ac44400dba36610771d28586e6e60b0d1`. DEV-07E-02C1 accepted and joined. Stop before DEV-07E-02C3.

## Baseline and custody

| Item               | Value                                                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline           | `b922c43ac44400dba36610771d28586e6e60b0d1`                                                                                                                           |
| Candidate          | `2de21b0d1662f22d19e38254ce8f98b7c35fa21a`                                                                                                                           |
| Branch             | `change/DEV-07E-02C2-story-play-exhaustive-state-mappings`                                                                                                           |
| Integration target | `main`                                                                                                                                                               |
| Worktree           | `/home/dskul/projects/offscreen-rpg` (Change branch; observability edits preserved uncommitted)                                                                      |
| Preserved          | Uncommitted `infra/development/config.mjs`, `config.test.mjs`, `docs/runbooks/development-observability.md`; untracked `launch-selection.json` (not in Change scope) |

## Scope

| File                                                      | Correction                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `packages/domain/story-play/src/commands/intent.ts`       | Replace `canonical` `typeof` switch with explicit type guards; preserve bytes and semantics |
| `packages/domain/story-play/src/progress/player-phase.ts` | Add `published` and `null` status cases before default preparing fallback                   |
| `packages/domain/story-play/src/workspace/file-errors.ts` | Replace `default` with `case undefined` on `contentFailureClass` switch                     |

Unit witnesses: `intent.test.ts`, `reads-story.test.ts`, `working.test.ts`. No maintained ESLint config, manifest, lockfile, CI or unrelated production edits.

## Independent review (candidate `2de21b0d1662f22d19e38254ce8f98b7c35fa21a`)

ChatGPT focused independent diff review 2026-12-09: **ACCEPTED.** Critical **0**, High **0**, Medium **0**, Low **0**. Baseline `b922c43ac44400dba36610771d28586e6e60b0d1`. Production source and regression witnesses accepted without further edits.

## Proof

| Check                                                                                            | Result                                                                                                |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `pnpm --filter @offscreen/story-play typecheck`                                                  | PASS                                                                                                  |
| Compiled unit tests `intent.test.js`, `reads-story.test.js`, `working.test.js`                   | **23** pass                                                                                           |
| Prettier on changed production and test paths                                                    | PASS (candidate)                                                                                      |
| Maintained `eslint.config.mjs` on changed production and test paths                              | PASS (candidate)                                                                                      |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on three production files                        | **0** findings (five selected typed rules); no parser/project-service failures                        |
| Joined-tree `2c37a0ae0` — typecheck, three unit test files, five-rule eslint on production files | PASS — **23** tests; **0** typed-rule findings on `intent.ts`, `player-phase.ts` and `file-errors.ts` |

**Regression witnesses added**

- `intent.test.ts`: mixed canonical witness (-0, omitted `undefined`, nested arrays/objects); nonfinite covers NaN and ±Infinity.
- `reads-story.test.ts`: `{ status: 'published', publicationId: null }` → `preparing`.
- `working.test.ts`: `refusalFor` content mapping, refusal identity, rollback codes 40P01/40001 (nested cause), unrelated errors → `undefined`.
