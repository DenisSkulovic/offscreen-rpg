# Durable execution

**Type:** cross-cutting concept view. **Concern:** how does long-running work, such as writing a passage, survive crashes, restarts and lost messages without doing anything twice?

**Requirements it satisfies:** [writing execution](../../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step) (Story Play), [durability and recovery](../../system/durability-and-recovery.md#required-behavior), [durable execution compatibility](../../system/compatibility-and-delivery.md#durable-execution).

Other background work does not run here: [P9](../solution-strategy.md#p9-background-work-gets-the-mechanism-of-its-kind) says which mechanism each kind gets.

## How it works

- **Admit, commit, then start.** The authoritative record of work is a database row committed by the owning package (an admission and its attempt). Only after that commit is the workflow started. A start that never happened is found later; the request that admitted the work never fails because of it.
- **Temporal runs, PostgreSQL decides.** [Temporal](https://temporal.io) holds workflow history, timers and retries; the Worker runs workflows and activities. Every decision with lasting effect (binding, sealing, settling, publishing) is an activity that commits to PostgreSQL and checks that the caller is the exact execution bound to that attempt.
- **The agent turn is workflow code.** Story Play runs the [agents](../../../packages/ai/agents/README.md) turn loop inside its attempt workflow over injected ports; the model calls and tool effects behind those ports are activities.
- **Retry by kind.** Control activities retry. Paid and tool activities run once; after an interruption the workflow asks the database what happened and repeats a model send only when it is proven unsent.
- **Reconciliation.** A scheduled reconcile workflow runs a bounded pass every 60 seconds: it starts pending attempts, settles the model calls an ended workflow left open, then publishes or fails its attempt, and removes history for erased content.
- **Payloads.** Every Client and Worker uses one data converter from [temporal-payloads](../../../packages/foundation/temporal-payloads/README.md): each payload is encrypted with AES-256-GCM under a rotating key ring, and payloads over 128 KiB go to object storage, leaving a reference in history.
- **One role per Worker process.** The [Worker](../../../apps/worker/README.md) is a generic host; the role's package (today only story-play) owns the workflows and activities.
