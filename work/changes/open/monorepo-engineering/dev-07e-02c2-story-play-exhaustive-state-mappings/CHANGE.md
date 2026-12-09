# DEV-07E-02C2 | Story Play exhaustive state mappings and canonical intent narrowing

**State: Candidate published (awaiting independent diff review).** Compact direct Change. Second batch of DEV-07E-02C Story Play typed-rule corrections. No Design, packet-readiness review or task DAG.

## Authority

Owner commission 2026-12-09, integration target `main`. Planner-inspected baseline `b922c43ac44400dba36610771d28586e6e60b0d1`. DEV-07E-02C1 accepted and joined. Stop before DEV-07E-02C3.

## Baseline and custody

| Item               | Value                                                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Baseline           | `b922c43ac44400dba36610771d28586e6e60b0d1`                                                                             |
| Candidate          | `ceb29fc85089db0db2543ef17a1d551b01b75544`                                                                             |
| Branch             | `change/DEV-07E-02C2-story-play-exhaustive-state-mappings`                                                             |
| Integration target | `main`                                                                                                                 |
| Worktree           | `/home/dskul/projects/offscreen-rpg`                                                                                   |
| Preserved          | Uncommitted `infra/development/config.mjs`, `config.test.mjs`; untracked `launch-selection.json` (not in Change scope) |

## Scope

| File                                                      | Correction                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `packages/domain/story-play/src/commands/intent.ts`       | Replace `canonical` `typeof` switch with explicit type guards; preserve bytes and semantics |
| `packages/domain/story-play/src/progress/player-phase.ts` | Add `published` and `null` status cases before default preparing fallback                   |
| `packages/domain/story-play/src/workspace/file-errors.ts` | Replace `default` with `case undefined` on `contentFailureClass` switch                     |

Unit witnesses: `intent.test.ts`, `reads-story.test.ts`, `working.test.ts`. No maintained ESLint config, manifest, lockfile, CI or unrelated production edits.

## Proof

| Check | Result |
| ----- | ------ |
| `pnpm --filter @offscreen/story-play typecheck` | PASS |
| Compiled unit tests `intent.test.js`, `reads-story.test.js`, `working.test.js` | **23** pass |
| Prettier on changed production and test paths | PASS |
| Maintained `eslint.config.mjs` on changed production and test paths | PASS |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on three production files | **0** findings (five selected typed rules); no parser/project-service failures |

**Regression witnesses added**

- `intent.test.ts`: mixed canonical witness (-0, omitted `undefined`, nested arrays/objects); nonfinite covers NaN and ±Infinity.
- `reads-story.test.ts`: `{ status: 'published', publicationId: null }` → `preparing`.
- `working.test.ts`: `refusalFor` content mapping, refusal identity, rollback codes 40P01/40001 (nested cause), unrelated errors → `undefined`.
