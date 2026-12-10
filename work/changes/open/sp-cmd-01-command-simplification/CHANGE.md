# Change: simplify Story Play existing-story command admission (SP-CMD-01)

**State:** Built-result review REVISE, proof correction only ([REVIEW.md](REVIEW.md)); witness corrected on refreshed `main` `67a1ae6d5`; awaiting focused proof confirmation (2026-12-10). Not joined.
**Kind:** `implementation` (simplification; requirements unchanged).
**Approval and owner:** owner-authorized assignment given by the owner in the Claude Code session, 2026-12-10, from a brief prepared with the ChatGPT coordinator; compact direct route, one Sonnet implementation agent.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing requirements (unchanged):** [Story Play requirements](../../../../packages/domain/story-play/REQUIREMENTS.md): Starting a story; Continuing a story; Commands, quotes and consent; Execution modes; Invariants (authorization, money and uncertainty, concurrency and durability). [CONVERGENCE §2.3](../../../designs/committee/first-playable/CONVERGENCE.md) lock order and the current Usage boundary.
> **Scope/permission:** `packages/domain/story-play/src/commands/` (`run-command.ts`, `retry.ts`, `quotes.ts`, `index.ts`, and the receiving modules named under Design; `decision.ts` and `start-opening.ts` removed), the internal and test import sites, the unit tests `commands.test.ts` and `quote.test.ts`, the package README command source map, this record and its session entry. Excluded: `launch.ts`, automatic opening semantics, Usage, funding algorithms, financial clearance, receipt encoding, schema/migrations, other packages, SPG-01.

## Outcome

A. **No nested command callbacks.** `StoryCommand` becomes plain data: the existing `CommandTuple` union (purpose + tuple) with actor, storyId, operationId and quoteToken. `CommandPlan` and the `plan()`/`admit()` closures go. `admitDecision`, `admitOpeningStart` and `admitRetry` live in `run-command.ts` with unchanged strict Zod parsing, signatures, invalid-input result and exported names; `decision.ts` and `start-opening.ts` are deleted without shims. `acceptStoryCommand` keeps its transaction sequence: intent, finance-first READ COMMITTED transaction, actor/payer, command key, story lock and read access, exact replay or conflict, current participant and fixed execution mode, phase (retry: from the retry target; missing or non-writer target refuses `retry_not_eligible` before the quote), live quote, payer refusal, shared content-scope lock, direct dispatch by purpose, receipt, best-effort hint after commit. The opening eligibility lookup moves after quote and payer validation, still under the story root lock; refusal precedence is unchanged.

B. **One retry-target read.** `readRetryTarget(tx, storyId, expectedAttemptId)` in `retry.ts` (the existing projection and predicates) serves both `quoteCommand` (`target?.purpose`; `retryPhase` deleted) and admission. `retryPlan` becomes the ordinary `admitRetryAttempt` with unchanged predecessor, clearance, composition, funding and ordinal rules. `retry.ts` imports `run-command.ts` for types only.

C. **Reconcile.** `commands/index.ts`, import sites and the README source map; no public export or HTTP schema change.

## Design (as built)

- **Plain command value.** `StoryCommand` is `CommandTuple` (now exported from `quotes.ts`) plus actor, storyId, operationId and quoteToken. `CommandPlan`, the `plan(tx, policy)` callback and the `admit(context)` closures are gone, and so are their `decision.ts` and `start-opening.ts` shells. `admitDecision`, `admitOpeningStart` and `admitRetry` are in `run-command.ts`. They keep the same strict schemas (now private, with no consumers) and the same signatures and `invalid_input` result. A private `storyCommand` splits parsed fields from the tuple.
- **Transaction sequence.** `acceptStoryCommand` builds the intent (`commandIntent`, now in `receipts.ts` beside the receipt that records and compares it). In the finance transaction it then: requires READ COMMITTED; locks actor/payer, command key and story; checks read access; replays or refuses `operation_conflict`; then calls `admitNewCommand`. `admitNewCommand` checks the participant, the fixed execution mode and the policy, then calls `commandPhase`. A missing, foreign or non-writer retry target refuses `retry_not_eligible` there, before the quote. Then it verifies the live quote, refuses a denied payer, takes the shared content-scope lock, calls `admitByPurpose` and inserts the receipt. The best-effort hint after commit is inlined. The order is unchanged from the baseline.
- **Dispatch.** `admitByPurpose` (private) sends a retry to `admitRetryAttempt`. For a decision or opening start it calls `eligibleAdmission` (`eligibility.ts`, next to `decisionEligibility`/`openingStartEligibility`) and then `createFundedAdmission`. `eligibleAdmission` covers decision eligibility → `continuationAfter`, and opening eligibility → foundation equality (`stale_head`) → `openingAfter`. The refusal order matches the baseline. The opening lookup now runs after quote and payer validation; it is read-only and still under the story root lock.
- **One retry-target read.** `readRetryTarget` (in `retry.ts`) has the same projection and the same attempt and story predicates. It returns `undefined` for a missing target or a non-writer purpose, and otherwise a target that also carries its storyId and attemptId. `commandPhase(tx, storyId, command)` (in `quotes.ts`) serves both `quoteCommand` and admission; `retryPhase` is deleted. `admitRetryAttempt(funded, target)` replaces the `retryPlan` closure with unchanged rules: `lockLatestAttempt` predecessor equality, `failed_known`, a non-null operation, `retryCleared` with the exact actor/account/purpose, captured configuration with `admittedCompositionHolds` before funding, a fresh attempt UUID and envelope, ordinal + 1 and the same admission. `isClearedForRetry` and `retryCleared` are unchanged. `retry.ts` no longer imports `run-command.ts`.
- **`createFundedAdmission` and `CommandContext`** moved unchanged to `funding.ts`, beside `openAttemptOperation`. The automatic opening (`continue-opening.ts`) imports them from there, and its contract is unchanged.
- **Runtime import graph:** `run-command` → `quotes`, `retry`, `receipts`, `eligibility`, `funding`; `quotes` → `retry`. `receipts` → `run-command` and `eligibility` → `quotes` are type-only. No runtime cycle.

**Removed machinery:** the `CommandPlan` interface; the function-valued `StoryCommand.plan`; the `plan()` and `admit()` closures (three nested callback layers); `decision.ts` and `start-opening.ts`; `retryPlan`; `retryPhase` and its separate query; `hintStoryChanged`; the exported but unused `decisionInputSchema`/`DecisionInput`/`commandFields` exports; the duplicated decision/opening "refusal → head guard → createFundedAdmission" sequences. Fixed debt pruned from `eslint-suppressions.json`: `retry.ts` (max-lines-per-function, max-params) and `run-command.ts` (max-lines-per-function).

**Footprint.** Command sources (`run-command`, `decision`, `start-opening`, `retry`, `quotes`, `eligibility`, `funding`, `receipts`, `index`, `continue-opening`): 1,867 → 1,864 lines. `run-command.ts` 264 → 293; `retry.ts` 192 → 166; `quotes.ts` 491 → 488; `eligibility.ts` 238 → 280; `funding.ts` 109 → 172; `receipts.ts` 150 → 177; `decision.ts` 67 → 0; `start-opening.ts` 66 → 0. The aim was fewer mechanisms (no callbacks, one target read, one phase mapping, one eligibility-to-admission path), not fewer lines. Consolidating the entry points into `run-command.ts` would have exceeded its 300-line limit. That was resolved by placing cohesive units with their owners (eligibility, funding, receipt intent, quote phase), not by suppressions.

## Results

Built on `main` `9532c7434` (no Story Play drift from the inspected `569b8a7da`) in worktree `offscreen-rpg-sp-cmd-01`; disposable `postgres:18.7-trixie` containers, fresh per run.

- Workspace dependency build PASS; Story Play build and `typecheck` PASS; typecheck of all 28 Story Play dependents (`turbo --filter=...@offscreen/story-play`) PASS.
- Story Play unit suite **417/417 PASS**. `commands.test.ts`'s matrix now also covers these, all without reaching a Usage lane:
  - committed decision, opening-start and retry receipts replay with no head and no retry attempt, and read no attempt row;
  - an expired quote refuses before opening eligibility and payer refusal;
  - a missing retry target refuses `retry_not_eligible` before quote expiry.

  `quote.test.ts`'s fixture returns the shared projection; foreign/missing attempt refusal is kept.

- Native `command-admission`, `admission` and `launch-admission`, serial, first candidate `abac59922`: 66/66 PASS in 6 of 8 complete runs. The other 2 failed the old witness "one decision key sent with two different options", which sent option 1 with the quote signed for option 0 and so assumed option 0 always won the command-key lock; the contract does not guarantee that order (review H01).
- **Correction (H01, test only).** The race witness now sends two independently valid server-issued quotes for the same actor, story and command key (option 0 through `quotedCommand`; option 1 through `quoteCommand` with the first command's key). Whichever wins, it asserts one `admitted`, one `operation_conflict`, `ONE_ADMISSION` and the persisted `chosen_option_ordinal` of the winning request. A new deterministic witness on a fresh passage sends option 1 with the option-0 quote before any receipt (`quote_invalid`, no writes), then the valid option-0 command (admitted, `ONE_ADMISSION`), then the altered request again (`operation_conflict`, no writes). No production change.
- Refreshed on `main` `67a1ae6d5` (clean merge; the Usage and Collections simplifications and Story Play retrieval changes are kept). Corrected candidate: Story Play `typecheck` PASS; unit **418/418 PASS**; native `command-admission` alone **29/29 PASS**; the three-suite campaign once **67/67 PASS**, each on a fresh container.
- `pnpm check:structure` PASS (against `67a1ae6d5`); `git diff --check` PASS.

## Remaining obligations

- Focused proof confirmation of the corrected candidate, then join.
- SPG-01 (uncommissioned) must consume this command baseline.
