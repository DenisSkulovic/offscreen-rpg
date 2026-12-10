# Observability platform requirements

**Type:** component requirements. **Owns:** what the development observability group and the release observability stack provide. **Does not own:** what every application reports, honest observations, bounded vocabularies and the infrastructure lifecycle rule ([observability and operability](../../../docs/system/observability-and-operability.md)); telemetry content and redaction ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md)); development trust ([security boundaries](../../../docs/system/security-boundaries.md#development-and-release-separation)); telemetry resource bounds ([performance and capacity](../../../docs/system/performance-and-capacity.md#invariants)); the application SDK ([`@offscreen/observability`](../../../packages/foundation/observability/README.md)); workstation evidence ([infra/monitoring](../../monitoring/REQUIREMENTS.md)).

## Purpose

Receive, admit, store and show the telemetry of the running applications: in development through an optional checkout-local group, and on a Kubernetes cluster through the release stack (the `release` profile; it targets the toolkit cluster `offscreen-release` today).

## Required behavior

### Development group

- **The Collector is the admission point.** It admits only the enrolled producer identities and, for each, the selected runtime metrics, the request duration histogram, the database pool metrics and query durations, the API's request and operation spans and the declared static log messages, as listed in [`dev/collector.yaml`](dev/collector.yaml). Unknown services, messages and metric shapes are rejected rather than merged into another series; where a producer's contract says so, an invalid optional field is removed and the record kept.
- **Authenticated interfaces.** The dashboard interface requires login, with no anonymous access or sign-up. Its metrics endpoint is authenticated separately with its own credential; the administrative credential is never reused or echoed and never reaches an application. Startup downloads nothing: no plugin is installed or updated.
- **Checkout-local TLS.** Each checkout has its own certificate authority and leaves, trusted exclusively, with no global TLS change. Private keys are readable only by their owner.
- **Custody separate from activation.** Structural custody and the validity of activation credentials are distinct. A verified owned group that is partial or failed can be inspected and stopped by exact identity even when only its activation credentials are invalid, never when its mount identity or ownership cannot be proven. Mount identity is what Docker can show: for Docker Desktop sources under WSL, the exact path under this checkout, so a file replaced at that path is accepted; where Docker exposes an inode, it must also match. There is no automatic key rotation, adoption, deletion, sibling stop or repair.
- **Recovery.** The group can be inspected, stopped and restarted under verified ownership.

### Release stack

- **Kept.** The release stack keeps the install, status and diagnostic contracts below until a separately authorized change. Being unused is no authority to retire it.
- **Composition.** Five independent releases share one namespace; their storage claims are retained on failure. The dashboard service is stateless with provisioned data sources and an installer-owned administrative credential; dashboard edits are not guaranteed to persist. There is no operator, broad scrape discovery, host mount, public service or automatic application wiring.
- **Immutable images.** All chart archives are verified before the first render. Each rendered workload has exactly its named container with the full expected image reference and no other regular, init or ephemeral container. The image lock holds exactly the expected unique roles in canonical form. A running Pod is ready only when its container's image identity equals the canonical reference; a missing, malformed or mismatched identity is not ready. Mutable tags are never pulled at install, and ensure performs no network chart discovery. Render and install consume the same descriptors.
- **Install-only lifecycle.** The stack is installed only when explicitly selected, never by default provisioning. A clean absent target is installed, a current ready one is left unchanged, and partial, foreign, legacy, pending or unreadable state refuses; a present empty namespace is not absent. A partial install is never resumed automatically. Durable intent precedes the first write; an unknown or failed mutation retains the namespace, credential, claims, release state and pending fence with its completed phases. Success requires a full ready observation with exact identity; structural success is not proof that signals flow. The [infrastructure lifecycle](../../../docs/system/observability-and-operability.md#infrastructure-lifecycle) rule applies throughout.
- **Bound to a frozen target.** Every cluster and package-manager call uses a private frozen snapshot of the selected cluster's configuration and an explicit context and namespace. The target identity (context, cluster control-plane container and endpoint, certificate authority, system and baseline namespace identities, and the target namespace once created) is rechecked before each mutation and before the pending fence is cleared. Ambient credential, proxy and package-manager overrides refuse. The lock is per context and never removed, so a stale or malformed pending record fences a recreated cluster too. Plan and status never create the lock or a pending record.
- **Structural inventory and readiness.** A bounded read-only inventory of the target namespace and release records decides status. Unknown ownership, unknown kinds, unreadable, forbidden, malformed or timed-out reads, terminating resources, stale generations, a partial bundle or a foreign namespace refuse. Status distinguishes absent, ready, partial, foreign, unreadable, legacy and refused with bounded reasons; pending is never ready or absent. Readiness is not a query test or a full drift guarantee.
- **Synthetic diagnostics.** The synthetic receiver, processors and exporter policy are pinned. HTTP is the protocol of signal acceptance; transport availability alone is not signal proof.
- **Ensure receipt.** Ensure returns a bounded receipt with operation, profile, outcome, state, reason, mutation (`none`, `confirmed` or `possible`), completed phases and pending state. A missing, malformed or contradictory receipt after launch is a failure with possible mutation, and no later phase runs. How the diagnostic reports this stack is owned by [infra/verification](../../verification/README.md#requirements).
- **Bounded time and output.** Every operation uses inclusive monotonic deadlines, checked before and after every command, with child timeouts clamped to the remaining budget, no new work after expiry and no retry extension. Command output, captures and receipts are bounded. A failure can never report success.

## Invariants

- **Checkout isolation** of the development group ([local environments](../../../docs/system/engineering-environment.md#local-environments)): lifecycle commands refuse foreign, ambiguous or unprovable ownership and never adopt, delete, repair or stop a sibling's group.
- **Release trust is limited.** The release stack receives only synthetic telemetry, on cluster-internal addresses, with no host networking, external ingress or backend access control. Its producers share one Collector, its queues and its failure domain. A producer's service name is classification, not authentication. No hostile-producer or tenant confidentiality is claimed.

## Bounds

- **Objective:** the development group's steady memory stays at or below 1.25 GiB sampled total (not yet measured). The memory ceilings, retention and exporter timeout are policy in the group's configuration ([`dev/`](dev/), root `compose.observability.yaml`) and the release [`values/`](values/).
- A measurement that misses a target does not authorize removing a backend, shortening retention, raising limits or changing release budgets.

> **Needs clarification:** application-side telemetry overhead has no quantitative objective.

> **Needs clarification:** the release stack's deadline budgets in [`identity.mjs`](identity.mjs) differ from the budgets selected in its design, and the source measures some deadlines with the wall clock where the monotonic clock is required. Which budgets are correct is the owner's decision.

## Not required

- A telemetry ledger or durable queue, lossless traces, exact totals or crash durability.
- Hostile same-host or tenant isolation, encrypted HTTP inside the local group, production capacity or a hosted deployment.
- Volume quotas: named volumes and time retention are not quotas.
- Application enrollment on the release stack, generalized upgrades or recovery, and full drift, provenance or executable-filesystem attestation.
- Workstation evidence: [infra/monitoring](../../monitoring/REQUIREMENTS.md).
