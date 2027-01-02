# Data integrity

**Type:** system requirements. **Owns:** which record is authoritative for each kind of state, how changes commit together, and why repeating a request never repeats its effect. **Does not own:** interrupted work and unknown outcomes ([durability and recovery](durability-and-recovery.md)), money ([financial integrity](financial-integrity.md)), or who may read or change what ([identity and access](identity-and-access.md)).

## Purpose

Every unit that reads or changes a story, an account or its spending relies on one answer to "what is true now" and on commands that take effect once. These guarantees keep that answer single and exact across the applications, packages and stores that make up Storyhand. The [information view](../architecture/information.md) shows which unit owns each kind of data; [transactions and idempotency](../architecture/concepts/transactions-and-idempotency.md) shows how the guarantees are met.

## Required behavior

**Command identity.** Constrained by [never charged twice](../product/policies/charges-and-spending.md#invariants) and [starting a story](../product/experience/story-creation.md#starting).

- Every command that changes state carries a stable operation identity, supplied once and frozen together with its complete intent.
- The same identity with an equal intent returns the original result and has no new effect. The same identity with a different intent is refused and changes nothing.
- A replay checks authority, the exact intent and the original result before any check of current freshness.
- A lost response, a conflict, a refusal or unavailability never permits a new identity for the same intent, on any client. A genuinely new attempt is a new, explicitly consented operation.

**Reads and progress hints.** Constrained by [reading is not steering](../product/experience/reading-and-choosing.md#invariants).

- A read scoped to its owner is the only source of committed truth for a client. Reads are observational: they never enqueue work, retry, call a provider or change state.
- A progress hint names what changed and carries no content. It is advisory: a missed hint is recovered by a read, and that read never creates a command, a regeneration or a fork.

**Forks.** Constrained by [forks](../product/story/continuity-and-history.md#forks) and [nothing crosses a fork](../product/storyteller/memory-and-research.md#invariants).

- A fork begins with exactly the state established at its starting passage, reconstructed from the committed record, and nothing established later in the story it came from, including derived knowledge, retrieval aids and the Storyteller's records. After the fork, nothing passes between the two stories. `(not built)`

## Invariants

**One authority per fact.**

- Each authoritative fact has exactly one owning unit, which is its only writer. Sharing a store, a reference between records or a deployment gives no other unit write authority, and splitting or combining processes never moves ownership of a fact.
- Committed state in the authoritative store is the only truth. Execution history, telemetry, caches, search indexes, retrieval aids, progress hints and object listings are derived or transient: they are rebuildable, never the sole copy of anything, and never consulted as authority for permissions, spending, preconditions or committed state. Losing any of them loses no truth.
- The model is not an authority. Its output is a proposal; only the Storyteller's authorized publication changes what a story has established, and publication rechecks current authority and the expected story state within its own commit ([what the Storyteller never decides](../product/storyteller/role-and-authority.md#what-the-storyteller-never-decides), [publication](../product/storyteller/library-and-workbench.md#publication)).

**Commits.**

- Changes that must agree commit together or not at all: a state change with its recorded facts, its command receipt and its intents for follow-up work; a passage with its changes to the Library. A failure leaves nothing half-written.
- Follow-up work runs only after its commit and rechecks authority when it starts.
- An acknowledgement that a command was received is a persisted receipt, not a committed result, and is never presented as one ([states](../product/experience/reading-and-choosing.md#states)).
- A transaction in the authoritative store contains only store work. No network call, provider call, object write, message or durable-execution effect happens inside it or while its locks are held.
- There is no atomicity across stores. Writing bytes to another store or completing durable work is not a committed business transition; the owning unit commits a durable reference to the result in the authoritative store.
- Concurrent writers whose changes affect the same authority serialize on the same facts, so no interleaving can break an invariant that a serial order would keep.
- **Lock order.** A transaction that locks across units takes its locks in this order, or in a prefix of it, and each lock group in a stable order within itself, so no two transactions wait on each other in a cycle: (1) Usage's advisory lock and then the rows of the payers in the order of their account ids, only for a finance transaction; (2) Stories' story root; (3) Stories' member and profile rows; (4) Story Play's rows, and with them the turns and tool calls that Agents keeps (a turn's row is inserted with its attempt and never updated, so no transaction waits on it); (5) Document Collections' rows of managed or adopted source collections, in id order; (6) Usage's rows, and after the body of a finance transaction Usage's totals, the platform's first ([USG-321](../../packages/commerce/usage/REQUIREMENTS.md#people-who-spend-at-once-do-not-wait-for-each-other)); nothing is locked after them. An operator's change takes Usage's own locks for it right after the advisory lock: a freeze the freeze lock, a platform limit the lock of such changes, an account's limit the lock of that account's limit changes. A transaction that changes the limits of several payers changes the platform's first and then the accounts' in the order of their ids, as local scripted provisioning does, so these locks are never taken in two orders. Opening an operation takes neither lock for limits. An authorization takes the freeze lock shared, after whatever it already holds, which is safe: whoever holds it alone waits for no row that an authorization holds ([USG-308](../../packages/commerce/usage/REQUIREMENTS.md#people-who-spend-at-once-do-not-wait-for-each-other)). Story Play reads reference (source) collections and never locks them; an adoption and its giving back do. The erasure of a story is the one transaction that locks source roots before rows of group (4): after the story's root, Stories gives the story's adoptions back ([STY-99](../../packages/domain/stories/REQUIREMENTS.md#erasure)), and only then come the rows of the attempts, the Library's root and Usage's rows. This makes no cycle, because nothing that holds an attempt's row or a Library's root asks for a source root: only an adoption and a giving back lock one, an adoption only where a story is created, before it has attempts, and a giving back only in an erasure. Two erasures take the source roots in the same order. A reference without an adoption record is the exception, a [known defect](../../packages/domain/stories/REQUIREMENTS.md#defects-to-fix): the database ends a wait in a cycle by failing one of the two. Stories never takes Usage's lock. Some transactions skip group (2): binding an attempt to its execution, which locks the attempt without the story's root, and the later correction of a model call's estimate. That is safe, because they wait only for rows of payers whom they already hold, or pass over rows that are held, and for nothing of the story. The stored-text store's writes run under the owning unit's lock, in that unit's group; its only own lock is a shared lock on the written scope's row, taken last. Story Play's settlement writes its text after Usage's rows, which is safe only because Usage's advisory lock serializes every finance transaction. A new cross-unit lock is placed in this order here first.
- **Lock order of a finance transaction, per payer.** `(not built)` Group (1) is no longer one lock for everybody ([USG-301](../../packages/commerce/usage/REQUIREMENTS.md#people-who-spend-at-once-do-not-wait-for-each-other)). A finance transaction then takes the rows of its payers before any other lock, as it already does after the one lock. The freeze lock and the locks of limit changes keep their places. They are advisory locks, which need no permission. Once a transaction has authorized an attempt, it locks nothing that a transaction of another payer can hold, except the totals. The reason: a freeze waits for that transaction and holds up every later authorization, so a transaction that holds such a lock and then asks for its own authorization would wait in a cycle. The operator's change of a limit of one account names nobody and waits for no payer's row. After the body, the platform's totals are written in parts, in the order of the parts. Usage waits for no supplier's identity: it tries an advisory lock of the identity and never waits for it, wherever it stands ([USG-312](../../packages/commerce/usage/REQUIREMENTS.md#people-who-spend-at-once-do-not-wait-for-each-other)). Groups (2) to (6) keep their order. Two people in one story pay from two accounts and then meet at the story's rows, so every finance transaction that locks them keeps this order, and Story Play's text write after Usage's rows no longer has the one lock to rest on.

**Effects happen once.**

- A command takes effect at most once per operation identity, whatever retries come from clients, services or durable execution. A service-to-service retry never applies a committed effect twice.
- Every side effect outside the authoritative store has a stable effect identity, recorded before the effect happens, by which its owner deduplicates it. A provider-assigned call identifier never identifies an effect, and durable execution's deduplication of its own work identities is not business-effect idempotency.
- A refusal that had no effect never consumes the effect identity of a committed write.
- A business event is an immutable fact recorded after its owner's commit. Replaying it is not a new command.

## Not required

- Atomic transactions spanning more than one store; consumers commit durable references instead.
- Resolving an unknown commit or effect outcome: [durability and recovery](durability-and-recovery.md#required-behavior).
- Concealing whether a resource exists from a caller who may not read it: [identity and access](identity-and-access.md).
