# DEV-07F backend quality batch 4: non-null assertion, nesting and complexity enforcement

**Status:** Built on `change/dev-07f-batch-4-structural-enforcement` from main `675fd0241`; awaiting focused independent review. Native ESLint only: no custom analyzer, suppression, generated config or new CI mechanism.

## What changed

- **Five non-null assertions removed** (no casts):
  - Usage `loadReconcileTargetByProviderEffect`: `const [row] = rows;` then the existing guard `rows.length !== 1 || row === undefined`. Query, uniqueness requirement and mapping unchanged.
  - Content Packages `readSourceFile`: `for (const [index, component] of components.entries())`. Symlink, identity, byte-limit and handle-cleanup code untouched.
  - Agents `message-window.ts` (3): both `getOwnPropertyDescriptor` sites now refuse (existing `code` / `invalid-json`) when the descriptor is absent, which previously threw a `TypeError`; getters are still never invoked. `buildToolResultMessage` refuses `invalid-input` for an absent outcome; the cardinality check and outcome classification are unchanged.
- **Witnesses** (existing `model-context.test.mjs`, +11 lines): a Proxy listing a key with no own descriptor, once as a JSON value and once as a message record, and a holey outcomes array. All refuse, none throw.
- **Three scoped native blocks in `eslint.config.mjs`** (+36 lines), enforced by the existing `lint:typed`:
  - `offscreen/backend-non-null-safety`: `no-non-null-assertion` on 14 of 19 backend workspaces (Agents, Entitlements, Usage, Admin, Content Packages, Stories, Storyteller, six foundation packages, Authn).
  - `offscreen/backend-nesting`: `max-depth` 3 on `apps/{api,worker}` plus the same workspaces except Agents and Entitlements: the first blocking structural-depth promotion.
  - `offscreen/backend-complexity`: `complexity` 10 on `temporal-payloads` (7 production files) and `authn` (8).
- Remain under the non-blocking audit only: Agents, Models, Entitlements, Story Play, Document Collections (depth and non-null); every other workspace for complexity. The full audit in `eslint.quality.config.mjs` (complexity, depth, 300/60 size, params) is unchanged; 300/60 stay review budgets, not quotas.
- Batch 3 statement corrected in its archived CHANGE: it has one justified local helper (`incompleteMessage`), not "no new helpers".

## Evidence (fresh worktree of main `675fd0241` plus this change)

- CI-form `turbo run build --force --continue --filter=@offscreen/{api,worker,models,usage,story-play}...` 19/19 PASS; `pnpm lint:typed` and `pnpm lint:web` exit 0. Complete backend JSON (`evidence/final-lint-typed-backend.json.gz`): 409 results, 0 errors, 0 warnings, 0 fatals, 6 suppressed. The scopes were clean on first run: no concurrent violation was found and nothing was excluded.
- `--print-config` per scope: non-null on agents, entitlements, usage, admin, content-packages, authn, temporal-payloads and off on api, worker, story-play, document-collections; depth 3 on api, worker, usage, admin, content-packages, temporal-payloads, authn and off on agents, entitlements, story-play, document-collections; complexity 10 only on temporal-payloads and authn.
- Quality audit before and after on the three touched files: `no-non-null-assertion` 5 to 0; every other finding unchanged (message-window: 4 complexity, 7 depth, max-lines, 2 long functions; source-files: complexity, 1 long function); no new crossing. Lines: message-window 662 to 666, source-files 138 to 137, reconcile 225 to 225.
- Tests: Agents full unit 135/135 (new witnesses included); Content Packages source-file tests 4/4; Usage `reconcile-held-generation` integration 1/1 on a throwaway PostgreSQL 18 container (removed).
- Not run: remote CI, browser, other integration suites (no source change there).

## Structure

Production source net -0 lines (+4 message-window, -1 source-files); config +36; test +11. No new file, helper, module or dependency. The 36 config lines are three declarative blocks, the smallest native way to scope the rules; a shared scope list was rejected as machinery for three arrays.

## Overlap

Edits touch three source files only; no overlap with other worktrees' uncommitted edits was checked beyond the reviewer's diff.

## Next

Remaining non-null hotspots, Agents/Models/Entitlements/Story Play/Document Collections structural findings, then further type-quality families.
