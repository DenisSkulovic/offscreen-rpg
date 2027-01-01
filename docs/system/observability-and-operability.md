# Observability and operability

**Type:** system requirements. **Owns:** what every application must report about itself, how health is reported, what alerts an operator, how operators observe and control the environments, and the lifecycle rule every infrastructure operation follows. **Does not own:** what telemetry may contain ([privacy and data lifecycle](privacy-and-data-lifecycle.md)), who may inspect a story ([identity and access](identity-and-access.md)), which records are authoritative ([data integrity](data-integrity.md)), secrets in output ([security boundaries](security-boundaries.md)), or how telemetry is built ([telemetry](../architecture/concepts/telemetry.md), [deployment](../architecture/deployment.md)).

## Purpose

Let developers and operators see what the applications, their dependencies and the Storyteller's attempts are doing, and operate every environment safely without an agent interpreting the output, while the applications stay correct when telemetry is off, down or losing data.

## Required behavior

### Telemetry

- **Every application takes part.** Each running application enrolls in the common telemetry, names its own producer identity and sends only signals that pass validation. Adding an application is routine enrollment, not a new design.
- **Useful diagnostic coverage.** Across the applications: structured logs; runtime metrics; HTTP request diagnostics (duration, method, route template, status, and whether the request completed or was aborted); authoritative-store diagnostics (pool state, query durations, and failure metrics `(not built)`); calls to outside services (how long each takes and how it ends); Storyteller execution diagnostics; and correlation from a request's logs to its trace. An application sends the signals that are meaningful for it, not necessarily every kind.
- **Optional activation.** Central telemetry is opt-in per environment and adds no prerequisite to ordinary startup. Telemetry infrastructure that is absent, unhealthy, foreign or unreachable leaves application startup and local logging intact; an exporter failure while running is loss, not a failure of the application. Explicitly enabled but invalid telemetry configuration may refuse startup, as the [observability package](../../packages/foundation/observability/REQUIREMENTS.md#required-behavior) states.
- **Navigable operator view.** Logs, metrics and traces can be queried and navigated, including from a log record to its trace, through views that distinguish fresh, stale, absent and zero.
- **Storyteller attempts are observable in development.** An authorized developer can follow a content-free trajectory of each actual Storyteller attempt, grouped by attempt: its identities, step outcomes, timings, step and try, tool names, stop reason, model, dispatch, settlement, tokens, known cost and coverage. Failed attempts are as visible as successful ones. The trajectory of an [evaluation run](privacy-and-data-lifecycle.md#invariants), and of no other, may also show the full text, whether a scripted or a real model wrote it `(not built)`.
- **Imported history is labelled.** A trace imported or reconstructed after the fact keeps original times only where evidenced, is visibly labelled as imported or reconstructed, and leaves missing content unknown. Recovering traces never reruns or synthesizes a generation.
- **Sensitive reads are audited first.** Every disclosure of private story content to a developer or operator is recorded before it is disclosed, and if the record cannot be written nothing is disclosed ([operator authority](../product/policies/operator-authority.md#invariants)).

### Alerts

- **What deserves an alert.** Something that needs a person: a program that should be running reports nothing any more `(built for the Worker and the API in the development group only)`; too many passages fail, too many requests fail `(both built in the development group only)`; the model supplier refuses our own account `(built in the development group only)`; no recovery of lost passages succeeds, work waits too long for a place, or Storyhand answers slowly, its open story pages left out of that figure `(not built)`. Other requirements add their own. A single failure raises none, except a refusal of our key or of our credit, which no retry repairs.
- **What an alert says.** The problem, since when, and where to look.
- **What an alert never holds.** No name, email address, story text or secret.
- **One problem, one alert.** One problem raises one alert, not one for each failure, and the alert ends when the problem does, or after the longest time that the environment names.
- **A stop on purpose is not a problem.** A program that a developer or an operator stopped on purpose raises no alert.
- **One place for the limits.** What turns a figure into an alert is written in one place in each environment.
- **Where it is shown.** An alert is shown in the tool that shows the telemetry. It is also sent by email before real people use Storyhand `(not built)`.

### Health

- **Health reports the process's own state.** Liveness reflects the process's own responsiveness and never a remote dependency's health. A local health status is not proof that remote work is being dispatched.
- **Readiness checks are bounded and read-only.** A readiness check changes nothing and finishes within a bounded time; an ambiguous observation reports not ready.
- **Optional dependencies never fail readiness.** The absence or failure of an optional dependency, such as the cache or telemetry, does not make an application unready.

### Operator control

- **Operable by a person.** An operator without specialist infrastructure knowledge can discover, plan, start, inspect, stop and diagnose each environment with a small set of documented commands.
- **Commands are safe to explore.** Help and malformed input never act. Unknown, repeated or conflicting arguments are refused before any mutation.
- **Machine output is a stable contract.** Machine-readable output is stable and kept separate from human output and progress. The presentation mode never changes what an operation does, what it authorizes or its exit status.
- **Status tells the truth.** Status never conflates installed with ready, requested with observed, inactive with failed, or missing with zero, and unknown stays unknown. Reports distinguish measured usage, requests, limits and estimates.
- **Plans authorize nothing.** A plan is read-only, distinguishes estimates from observed facts and grants no permission to mutate.
- **Failures leave a safe next step.** An operation reports completion only when its readiness predicate holds. On failure it reports the phase, the target, which mutations are known, partial or unknown, and a safe next step, and never recommends destructive cleanup by default.

### Infrastructure lifecycle

Every operation that creates, changes or stops infrastructure, in any environment, follows this rule:

- **Declarative and idempotent.** Infrastructure is described as desired state in the repository and applied by its native tool (Helm, Docker Compose). Applying an unchanged definition changes nothing; applying a changed one, including a version upgrade, converges the target to it.
- **A preview before change.** What an apply would change can be shown without changing the target.
- **Bound to an explicit target.** Every operation names its target (a Kubernetes context, a Compose project) and never acts on an ambient default.
- **Only what it owns.** An operation never adopts, overwrites or deletes a resource the definition did not create, and refuses when such a resource is in its way.
- **Data survives everything but teardown.** Applying, upgrading, removing a service from the selection or stopping an environment never deletes persistent data. Deleting data is a separate teardown operation with explicit confirmation of its target.
- **Unknown outcomes are inspected.** After a failed or interrupted apply, the target's state is inspected before the next apply; an uncertain schema migration is handled by [compatibility and delivery](compatibility-and-delivery.md#schema-changes).

## Invariants

- **Telemetry never changes an outcome.** A backend outage, export failure, queue loss, admission rejection or diagnostic loss changes nothing but telemetry: never story execution, financial settlement, cancellation or erasure. No business transaction depends on telemetry.
- **Honest observations.** Missing, stale, refused, failed and unknown observations are never presented as successful, fresh or zero. Returned or completed is not success, and cancelled stays cancelled. Trace coverage is unknown unless compared with the authoritative records.
- **Bounded vocabularies.** Each producer's identity, messages, metric shapes and attribute vocabularies are fixed and bounded, and request and trace identifiers are never index labels. A signal of an unknown producer, message or shape is rejected rather than merged into another series; a Storyteller trace record with any unrecognized content is dropped whole, never trimmed.
- **One writer per producer identity.** A process never emits telemetry under another producer's identity. Execution lifecycle events carry bounded classifications and exact execution identities.

## Best effort

Delivery of every signal: bounded queues and timeouts, with loss possible on outage, overflow, saturation or crash. No retry, persistence, zero-loss or exact-total guarantee. It never obstructs an application, execution, settlement or erasure. Resource bounds on telemetry are in [performance and capacity](performance-and-capacity.md#invariants).

## Not required

- A durable telemetry queue, lossless traces or exact totals.
- Isolation between hostile users of one workstation.
- Staff investigation of a story: a [product capability](../product/experience/operator-investigation.md) owned by Admin, not by telemetry.
