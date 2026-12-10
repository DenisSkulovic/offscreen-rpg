# Redis platform

Optional disposable Redis instance on the release environment: its chart, installer, readiness observer and recovery fence. Operation: [Redis runbook](../../../docs/runbooks/kubernetes/redis.md) and [failure recovery](../../../docs/runbooks/kubernetes/redis-failure-recovery.md). The cache client contract belongs to [`@offscreen/cache`](../../../packages/foundation/cache/README.md); daily development uses the Compose Redis of [infra/development](../../development/README.md#requirements).

## Requirements

### Purpose

Provide an optional, disposable cache instance on the release environment as a trusted fixture, with no automatic application wiring.

### Required behavior

- **Single mutation owner with a durable fence.** Ensure has one private mutation owner per context. It writes a durable pending record before its first write, retains it on any failure or uncertainty, and clears it only after a verified complete operation. The record never expires and is never cleared automatically; reads never clear it. Recovery is owner-reviewed under the same lock, never automated.
- **Admission.** A fresh install happens only when no release record exists, including reserved storage records that the release list omits. An existing installation is compatible only as the exact first deployed revision with equal manifest and values, the expected live objects and a ready process; any other state refuses. There is no upgrade, rollback, repair or uninstall, and existing objects not created by this installer are never adopted, deleted or patched. The [infrastructure lifecycle](../../../docs/system/observability-and-operability.md#infrastructure-lifecycle) rule applies.
- **Readiness** is read-only and establishes the installed intent, bounded live compatibility and runtime behavior through protocol probes between two identity snapshots. Any ambiguity, churn or unknown response is not ready. That an optional cache never fails application readiness is a [system guarantee](../../../docs/system/observability-and-operability.md#health).
- **Verification** runs the production lifecycle only in internally generated disposable namespaces, one at a time, with explicit confirmation, and cleans up only by exact identity, without baseline writes.

### Invariants

- No persistence, no host exposure, no authentication: an unauthenticated trusted fixture.
- Observer output never carries secret payloads.

### Not required

- Persistence, authentication, shared pools, capacity or a hosted deployment. A hosted instance would need authentication, network isolation or TLS, an eviction policy and recovery derived from measured requirements.
- Protection against arbitrary or distributed writers: the lock coordinates cooperating local writers of one user.
- A guarantee that every drift is detected, or an atomic snapshot.
