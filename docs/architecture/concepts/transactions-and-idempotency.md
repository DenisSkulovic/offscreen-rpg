# Transactions and idempotency

**Type:** cross-cutting concept view. **Concern:** how does each change commit coherently, and why does repeating a request never repeat its effect?

**Requirements it satisfies:** [data integrity: required behavior](../../system/data-integrity.md#required-behavior) and [invariants](../../system/data-integrity.md#invariants), [durability and recovery](../../system/durability-and-recovery.md#required-behavior), [commands, quotes and consent](../../../packages/domain/story-play/REQUIREMENTS.md#admitting-a-step) and [publication](../../../packages/domain/story-play/REQUIREMENTS.md#publication) (Story Play), [financial integrity](../../system/financial-integrity.md#required-behavior) (spending).

## How it works

- **The owner holds the transaction.** A business transaction is opened by the package that owns the change, over the shared Drizzle client from [db](../../../packages/foundation/db/README.md). A package that needs another package's change inside the same commit calls that package's transaction-scoped operation, as story-play does with Usage at admission.
- **Lock order.** When a transaction touches money, Usage's finance lock is taken before any finance read or write, in the canonical order its contract defines, so concurrent admissions cannot together exceed a limit. Once [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631) is built (not built), they can pass it only by the bound of [financial integrity](../../system/financial-integrity.md#invariants).
- **Command keys and receipts.** Every command that changes state carries a client-chosen key. Its first commit records a receipt that recognizes the complete intent, by the intent itself or by a fingerprint of it ([Stories](../../../packages/domain/stories/REQUIREMENTS.md#a-request-sent-again) keeps the fingerprint alone); a repeat with the same key and intent returns that receipt with no new effect, and a repeat with a different intent is refused.
- **Atomic boundaries.** Admission commits the receipt, admission, attempt and financial operation together. Publication commits the passage, its documents, the edition and the attempt's final state together. A failure leaves nothing half-written.
- **Commit-unknown.** In Usage, a transaction whose commit acknowledgement is lost is resolved by reading the outcome back from the primary; it is never replayed blindly. Elsewhere a repeated command key gives the same protection.
- **Effects outside the database.** A model call or a tool effect has a stable identity recorded before it happens, so recovery can tell whether it happened ([durable execution](durable-execution.md), [cost control](cost-control.md)).
