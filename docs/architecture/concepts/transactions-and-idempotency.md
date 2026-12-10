# Transactions and idempotency

**View:** cross-cutting concept. **Concern:** how does each change commit coherently, and why does repeating a request never repeat its effect?

**Requirements it satisfies:** [frozen operation identity](../../system/platform/http-api-and-client-contracts.md#frozen-operation-identity), [error and uncertainty recovery](../../system/platform/http-api-and-client-contracts.md#error-and-uncertainty-recovery), [commands, quotes and consent](../../../packages/domain/story-play/REQUIREMENTS.md#commands-quotes-and-consent) and [publication](../../../packages/domain/story-play/REQUIREMENTS.md#publication) (Story Play), [selected authority and dispatch boundary](../../system/platform/spending-and-entitlements.md#selected-authority-and-dispatch-boundary) (spending).

## How it works

- **The owner holds the transaction.** A business transaction is opened by the package that owns the change, over the shared Drizzle client from [db](../../../packages/foundation/db/README.md). A package that needs another package's change inside the same commit calls that package's transaction-scoped operation, as story-play does with Usage at admission.
- **Lock order.** When a transaction touches money, Usage's finance lock is taken before any finance read or write, in the canonical order its contract defines, so concurrent admissions cannot together exceed a limit.
- **Command keys and receipts.** Every command that changes state carries a client-chosen key. Its first commit records a receipt with the complete intent; a repeat with the same key and intent returns that receipt with no new effect, and a repeat with a different intent is refused.
- **Atomic boundaries.** Admission commits the receipt, admission, attempt and financial operation together. Publication commits the passage, its documents, the edition and the attempt's final state together. A failure leaves nothing half-written.
- **Commit-unknown.** In Usage, a transaction whose commit acknowledgement is lost is resolved by reading the outcome back from the primary; it is never replayed blindly. Elsewhere a repeated command key gives the same protection.
- **Effects outside the database.** A model call or a tool effect has a stable identity recorded before it happens, so recovery can tell whether it happened ([durable execution](durable-execution.md), [cost control](cost-control.md)).
