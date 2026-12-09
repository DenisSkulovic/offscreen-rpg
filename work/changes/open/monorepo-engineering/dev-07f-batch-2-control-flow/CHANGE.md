# DEV-07F backend quality batch 2: optional guards and array types

**Status:** built on `change/dev-07f-batch-2-control-flow` (source `c5a3c7b73`, from main `c26197511`); awaiting one focused independent review. Compact direct Change; scope is the nineteen backend production scopes (409 files), `lint:typed`, scope globs and CI unchanged.

## What changed

- **`@typescript-eslint/prefer-optional-chain` (49 findings) and `@typescript-eslint/array-type` (4) are permanent**, preset-default options, in `offscreen/backend-type-aware` (+2 config lines; 33 rules now active: the earlier 31 plus these two). `allowPotentiallyUnsafeFixesThatModifyTheReturnType` stays off.
- **Source:** 45 production files, net **−29** lines. Native fixes for 8 optional-chain and 4 array-type sites; the other 41 optional-chain sites were rewritten by hand in the same shape: `x === undefined || x.p !== V` and `!x || x.p !== V` become `x?.p !== V`; `!x || !x.enabled` becomes `!x?.enabled`; `x && x.p === V` becomes `x?.p === V`.
- **Equivalence rule applied.** A missing row still refuses with the same code, because every compared value `V` is a literal or a value typed `string` (or `string | null`; `null !== undefined`), never `undefined`. In multi-clause guards the compiler enforces this: a later `x.q` after `x?.p !== V` only type-checks when `V` cannot be nullish. The expression type of each guard is unchanged (all are boolean conditions), so no return-type-changing fix was needed. No assertions, casts or suppressions were added; none of the original refusals were weakened and no site had to be retained.
- Not touched, as instructed: `consistent-type-definitions`, `non-nullable-type-assertion-style`, database-derived `Number()` conversions; no full-preset autofix.

## Evidence

- Clean prerequisite build in a fresh worktree of the source commit (no prior `dist`): CI-form `turbo run build --force --continue --filter=@offscreen/{api,worker,models,usage,story-play}...` 19/19 PASS. `pnpm lint:typed` exit 0 and `pnpm lint:web` exit 0 there. Complete native ESLint JSON: `evidence/final-lint-typed-backend.json.gz` (409 results, 0 errors, 0 warnings, 0 fatals, 6 suppressed, unchanged).
- `tsc --noEmit` PASS and unit tests PASS on the nine touched packages: agents 135, entitlements 102, usage 106, content-packages 23, stories 41, storyteller 33, text-versioning 13, document-collections 186, story-play 418.
- **Disposable PostgreSQL 18** (throwaway container on loopback, removed afterwards): usage integration 109/109 (with `USAGE_TEST_DISPOSABLE=1`, `USAGE_TEST_ADMIN_URL`, `USAGE_TEST_PG_MAJOR=18`), storyteller 31/31, stories 32/32 PASS. **story-play integration 302/315 and document-collections 127/131 fail with the identical set of failing test names on pristine main `c26197511`** (13 `unresolved_effect` admission refusals in the story-play launch/settlement suites; RET-Q1 ×2 and STOR-Q3 in document-collections), so they are not caused by this batch and remain open on main. entitlements, content-packages and agents have no integration suite.
- Rebuilding over an existing `dist` can reproduce TS2742 at `story-play/src/reads/archive.ts(161)` (seen again in this worktree after a forced rebuild); a clean tree builds. Treat only fresh-tree builds as qualification.
- Not run: remote CI, browser.

## Structural comparison (touched files, before on `c26197511` → after)

Functions over 60 lines 49→49, over 100 lines 29→29, complexity over 10 46→46: only guard expressions changed, so no function crossed a threshold. Physical-line changes: `submit-proposal.ts` 655→651, `revisions.ts` 99→95, `grep.ts` 629→624, `edit.ts` 559→556, `settlement.ts` 996→994, `eligibility.ts` (document-collections) 39→37, and one line each in `operations.ts` 1372→1371, `schema.ts` 189→188, `stream.ts` 502→501, `commit.ts` 300→299, `fence.ts`, `read-fence.ts`, `not-invoked.ts`, `usage.ts`, `publish.ts`. 17 touched files remain over 300 lines, all inherited; none grew: `operations.ts` 1371, `admin.ts` 1000, `settlement.ts` 994, `search.ts` 899, `dispatch.ts` 818, `message-window.ts` 662, `submit-proposal.ts` 651, `grep.ts` 624, `edit.ts` 556, `workspace-tools.ts` 536, `edit-files.ts` 506, `stream.ts` 501, `eligibility.ts` (entitlements) 454, `read.ts` 437, `usage.ts` 376, `reserve.ts` 356, `local-live-funding.ts` 301.

## Overlap with other worktrees' uncommitted edits (not mutated)

`offscreen-rpg-domain-craft-01` has uncommitted edits in 13 of the same files and `offscreen-rpg-r02-checkpoint` in 3 (`workspace-tools.ts`, `commit.ts`, `admission.ts`). No changed line is shared: their edits are import and other hunks, so a rebase should merge cleanly, but the owners will see adjacent hunks in: stories `references.ts`, `save-configuration.ts`, `members.ts`; story-play `commit.ts`, `story-view.ts`; storyteller `publish.ts`, `resolve.ts`, `clone-profile.ts`, `blob-store.ts`; document-collections `grants.ts`, `edit.ts`, `read.ts`, `search.ts`, `admission.ts` (text-versioning); agents `workspace-tools.ts`.
