# DEV-07F backend quality batch 4: five non-null assertions removed

**Status:** Done at source scope. Source ACCEPT at `248f7a9d7` (reviewed on main `675fd0241`); corrected and rebased onto main `ab00555d5` before join; squash join `bb3687fd5`. Native ESLint only; no custom analyzer, suppression or new mechanism.

## What changed

- **Five non-null assertions removed** (no casts):
  - Usage `loadReconcileTargetByProviderEffect`: `const [row] = rows;` with the existing guard `rows.length !== 1 || row === undefined`. Query, uniqueness requirement and mapping unchanged.
  - Content Packages `readSourceFile`: `for (const [index, component] of components.entries())`; symlink, identity, byte-limit and handle-cleanup code untouched.
  - Agents `message-window.ts` (3): both `getOwnPropertyDescriptor` sites refuse with the existing code when the descriptor is absent (previously a `TypeError`; getters are still never invoked). `buildToolResultMessage` refuses `invalid-input` for an absent outcome.
- **Witnesses** (existing `model-context.test.mjs`, +14 lines): a Proxy listing a key with no own descriptor as a JSON value (`invalid-json`) and as a message record (exact `message-shape` code, asserted outside the shared loop), and a holey outcomes array (`invalid-input`).
- **Baseline pruned by exactly five:** `pnpm check:structure --prune` removed the non-null entries for `message-window.ts` (3), `reconcile-held-generation.ts` (1) and `source-files.ts` (1) from `eslint-suppressions.json`; nothing else changed.
- **Superseded and removed before join:** three scoped ESLint blocks (`offscreen/backend-non-null-safety`, `backend-nesting`, `backend-complexity`, +36 lines) that the candidate first proposed. Main's repository-wide `check:structure` gate enforces the same thresholds, so `eslint.config.mjs` is unchanged by this Change.
- Batch 3's archived CHANGE corrected: one local `incompleteMessage` helper, not "no new helpers".

## Evidence (rebased tree on main `ab00555d5`)

- CI-form forced build 19/19. `pnpm check:structure --prune` then `pnpm check:structure` pass against `ab00555d5`. It reports worsening magnitudes in already-oversized functions: `plainRecord` complexity 12 to 13, `jsonValue` 62 to 63 lines and complexity 24 to 25, `message-window.ts` 662 to 666 lines; `readSourceFile` improves 76 to 75 lines. These come from the explicit refusals and are accepted by the review as justified malformed-input handling.
- Backend `lint:typed` globs: 409 results, 0 errors, 0 warnings (archived `evidence/final-lint-typed-backend.json.gz`, run with `--pass-on-unpruned-suppressions`); `lint:web` likewise 0 findings. **Plain `pnpm lint:typed` and `pnpm lint:web` exit 2 with "suppressions left that do not occur anymore" even with main's own unmodified baseline** (verified with main's file): a partial-glob lint cannot see the entries for files outside its globs. That is inherited from the structure gate landing, not from this Change; `check:structure` is the authoritative gate.
- Agents unit 135/135 and typecheck clean; Content Packages source-file tests 4/4; Usage `reconcile-held-generation` integration 1/1 on a throwaway PostgreSQL 18 container (reviewed-candidate run, source unchanged since).
- Not run: remote CI, browser.

## Structure

Production source +11 / -8 (net +3), test +14, baseline -11 JSON lines (five entries). No new file, helper or dependency.

## Next

Shrink the inherited structural baseline by simplifying whole mechanisms; no further per-rule configuration blocks.
