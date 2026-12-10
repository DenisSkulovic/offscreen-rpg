# Change: simplify Story Play existing-story command admission (SP-CMD-01)

**State:** In construction (2026-12-10).
**Kind:** `implementation` (simplification; requirements unchanged).
**Approval and owner:** owner-authorized assignment given by the owner in the Claude Code session, 2026-12-10, from a brief prepared with the ChatGPT coordinator; compact direct route, one Sonnet implementation agent.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing requirements (unchanged):** [Story Play requirements](../../../../packages/domain/story-play/REQUIREMENTS.md): Starting a story; Continuing a story; Commands, quotes and consent; Execution modes; Invariants (authorization, money and uncertainty, concurrency and durability). [CONVERGENCE §2.3](../../../designs/committee/first-playable/CONVERGENCE.md) lock order and the current Usage boundary.
> **Scope/permission:** `packages/domain/story-play/src/commands/` (`run-command.ts`, `retry.ts`, `quotes.ts`, `index.ts`; `decision.ts` and `start-opening.ts` removed), the internal and test import sites, the unit tests `commands.test.ts` and `quote.test.ts`, the package README command source map, this record and its session entry. Excluded: `launch.ts`, automatic opening semantics, Usage, funding algorithms, financial clearance, receipt encoding, schema/migrations, other packages, SPG-01.

## Outcome

A. **No nested command callbacks.** `StoryCommand` becomes plain data: the existing `CommandTuple` union (purpose + tuple) with actor, storyId, operationId and quoteToken. `CommandPlan` and the `plan()`/`admit()` closures go. `admitDecision`, `admitOpeningStart` and `admitRetry` live in `run-command.ts` with unchanged strict Zod parsing, signatures, invalid-input result and exported names; `decision.ts` and `start-opening.ts` are deleted without shims. `acceptStoryCommand` keeps its transaction sequence: intent, finance-first READ COMMITTED transaction, actor/payer, command key, story lock and read access, exact replay or conflict, current participant and fixed execution mode, phase (retry: from the retry target; missing or non-writer target refuses `retry_not_eligible` before the quote), live quote, payer refusal, shared content-scope lock, direct dispatch by purpose, receipt, best-effort hint after commit. The opening eligibility lookup moves after quote and payer validation, still under the story root lock; refusal precedence is unchanged.

B. **One retry-target read.** `readRetryTarget(tx, storyId, expectedAttemptId)` in `retry.ts` (the existing projection and predicates) serves both `quoteCommand` (`target?.purpose`; `retryPhase` deleted) and admission. `retryPlan` becomes the ordinary `admitRetryAttempt` with unchanged predecessor, clearance, composition, funding and ordinal rules. `retry.ts` imports `run-command.ts` for types only.

C. **Reconcile.** `commands/index.ts`, import sites and the README source map; no public export or HTTP schema change.

## Proof plan

Fresh workspace build; Story Play typecheck and unit suite (with the extended refusal/replay matrix and the adapted quote fixture); native `command-admission`, `admission` and `launch-admission` integration suites serially on a disposable PostgreSQL fixture; `pnpm check:structure`; `git diff --check`.

## Results

Pending.
