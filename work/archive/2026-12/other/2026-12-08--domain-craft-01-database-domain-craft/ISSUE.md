# DOMAIN-CRAFT-01 | Database and domain engineering craftsmanship

**State: DONE at source scope.** Compact direct Change, squash-joined to `main` at the owner's direction on 2026-12-08 after independent focused review. Not operational qualification or architectural acceptance.
**Kind:** implementation, behavior-preserving organizational refactor.
**Authority:** owner compact direct commission DOMAIN-CRAFT-01, continued by a second client at the owner's direction on 2026-12-08.
**Integration target:** `main`.

## Baseline

| Ref                | SHA                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------- |
| Planner-observed   | `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`                                                |
| Actual branch base | `0104ae01d034`                                                                            |
| Worktree / branch  | `/home/dskul/projects/offscreen-rpg-domain-craft-01-redo` · `change/domain-craft-01-redo` |

An earlier uncommitted attempt in `../offscreen-rpg-domain-craft-01` was not used and is left untouched.

## Scope

- **T01:** `Db`, `Tx`, `Executor` owned by `@offscreen/db`. Consumer files rewritten: Story Play 100, Document Collections 32, Stories 14, Storyteller 13, database foundation 2. `storyteller/src/db/types.ts` and the Document Collections definitions and re-exports removed. No temporary re-export. No dependency or lockfile change.
- **T02:** `profiles/operations.ts` split into `create-profile.ts`, `revisions.ts`, `members.ts`, `availability.ts`, `mutation.ts`. Storyteller `src/` 22 to 25 files, 3021 to 3038 lines. Public exports unchanged.
- **T03:** Storyteller README created; Stories, Document Collections and database READMEs and `stack-data.md` reconciled. `code-quality.md` already states the rules and is unchanged.

**Exclusions:** no schema, migration, SQL, transaction, lock, authorization, idempotency or result-contract change.

**Held:** `packages/commerce/usage` keeps its own `Db`/`Tx` aliases (`src/db/queries.ts`, one integration test). Usage is outside this assignment.

## Proof

| Check                                                                                             | Result                                                                                                 |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `pnpm turbo run build typecheck` (51 tasks) after T01                                             | PASS                                                                                                   |
| Unit tests after T01: db 45, storyteller 33, stories 41, document-collections 186, story-play 305 | PASS                                                                                                   |
| Emitted JavaScript of the 160 modified T01 files, before and after                                | identical                                                                                              |
| Storyteller typecheck, build, unit 33/33 after T02                                                | PASS                                                                                                   |
| `pnpm --filter @offscreen/storyteller test:integration`, disposable PostgreSQL 18.7, after T02    | PASS 31/31                                                                                             |
| `pnpm lint:deps`                                                                                  | 0 errors, 25 warnings; module-graph 0 errors                                                           |
| ESLint on changed TypeScript                                                                      | 2 errors, both present at base (`story-play/src/admission/quote.ts`, `storyteller/src/profile-use.ts`) |
| `pnpm repo:docs-health`                                                                           | 14 violations in files this Change does not edit                                                       |
| Other native integration suites                                                                   | NOT RUN (type-only change, identical output)                                                           |

## Independent focused review

One read-only review of `0104ae01d..74feb67ea`: no Critical or High; no code findings. One Medium (stale `operations.ts` path in the starter-content design) and four Low documentation inaccuracies, all corrected in the following documentation-only commit.

## planned-impact.v1

| Plane         | Change                                                                         |
| ------------- | ------------------------------------------------------------------------------ |
| **Product**   | unchanged                                                                      |
| **Technical** | changed: `.agents/rules/stack-data.md`; package READMEs                        |
| **Code**      | changed: type ownership and Storyteller file organization; behavior-preserving |
| **Related**   | changed: this record and the open Changes index                                |

## Reconciliation ledger

Technical claims reconciled in the four package READMEs, `stack-data.md` and the starter-content design source map. Open and archive indexes and the December ledger updated. No STATUS, QUEUE or roadmap change: no capability or priority moved.
