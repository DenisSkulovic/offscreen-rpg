# Durable execution

**Type:** cross-cutting concept view. **Concern:** how does long-running work, such as writing a passage, survive crashes, restarts and lost messages without doing anything twice?

**Requirements it satisfies:** [erasure](../../system/privacy-and-data-lifecycle.md#erasure), [writing execution](../../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step) (Story Play), [durability and recovery](../../system/durability-and-recovery.md#required-behavior), [durable execution compatibility](../../system/compatibility-and-delivery.md#durable-execution).

Other background work does not run here: [P9](../solution-strategy.md#p9-background-work-gets-the-mechanism-of-its-kind) says which mechanism each kind gets.

## How it works

- **Admit, commit, then start.** The authoritative record of work is a database row committed by the owning package (an admission and its attempt). Only after that commit is the workflow started. A start that never happened is found later; the request that admitted the work never fails because of it.
- **Temporal runs, PostgreSQL decides.** [Temporal](https://temporal.io) holds workflow history, timers and retries; the Worker runs workflows and activities. Every decision with lasting effect (binding, sealing, settling, publishing) is an activity that commits to PostgreSQL and checks that the caller is the exact execution bound to that attempt.
- **The agent turn.** Story Play runs the [agents](../../../packages/ai/agents/README.md) turn loop as workflow code over injected ports ([0008](../../decisions/0008-temporal-durable-execution.md#decision)). Four kinds of activity do the work: one prepares the attempt, one makes a model call, one runs a tool call, one publishes the passage or records the failure. The workflow holds what the turn has gathered, such as the files read, so after a lost worker the turn goes on at the next step.
- **Run again, never sent again.** Temporal runs an activity again when its worker is lost. The activity first asks the database what happened: a recorded call answers from its record, and a model send is repeated only when it is proven unsent.
- **The image job.** [Image Jobs](../../../packages/ai/image-jobs/README.md) owns the Workflow that waits for a generated image on durable timers, and its Activities. Story Play exports the Workflow from its own Workflows file and starts it once for each illustration.
- **Reconciliation.** A scheduled reconcile workflow runs a bounded pass every 60 seconds: it starts pending attempts, settles the model calls an ended workflow left open, then publishes or fails its attempt.
- **Payloads.** Every Client and Worker uses one data converter from [temporal-payloads](../../../packages/foundation/temporal-payloads/README.md): each payload is encrypted with AES-256-GCM under a rotating key ring, one that arrives unencrypted is refused, and payloads over 32 KiB go to object storage, leaving a reference in history.
- **Erasure.** The histories and stored payloads of an erased story are not deleted with it and stay encrypted ([0016](../../decisions/0016-histories-lapse.md)). A history lapses with the retention of its namespace. _Target_, selected by the same record and carried by [issue 151](https://github.com/DenisSkulovic/offscreen-rpg/issues/151): stored payloads expire too, both within the [bound of the system](../../system/privacy-and-data-lifecycle.md#bounds). No rule expires them yet.
- **Roles are chosen by settings.** A Worker process runs one role, several or all of them. The [Worker](../../../apps/worker/README.md) is a generic host; the role's package (today only story-play) owns the workflows and activities.
