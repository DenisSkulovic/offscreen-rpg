# Redis platform

Optional disposable Redis instance for Kubernetes, part of the infrastructure toolkit: its chart, installer, readiness observer and recovery fence. Operation is [below](#operating). The cache client contract belongs to [`@offscreen/cache`](../../../packages/foundation/cache/README.md); daily development uses the Compose Redis of [infra/development](../../development/README.md#requirements).

## Requirements

### Purpose

Provide an optional, disposable cache instance on a Kubernetes cluster as a trusted fixture, with no automatic application wiring.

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

## Source map

| Path | Holds |
| --- | --- |
| `chart/` | The chart: ConfigMap `redis-config`, Deployment `redis` (one replica, `Recreate`, emptyDir data, memory and CPU limits from validated values) and the `ClusterIP` Service `redis` |
| `install.sh` → `install.mjs` | `plan`, `ensure`, `smoke` and `smoke-failure` for the `release` profile |
| `custody.mjs` | The per-context lock and pending record |
| `inventory.mjs`, `readiness.mjs` | The read-only observer |
| `tests/` | Source tests |

## Operating

The installer targets `offscreen-release`. Create it first ([clusters](../../clusters/README.md#create-check-and-delete-offscreen-release)). Run these commands from the repository root.

### Install

```sh
OFFSCREEN_REDIS_ENSURE=authorized infra/platform/redis/install.sh
```

Expected: `Redis install is ready on context kind-offscreen-release.` The installer takes no arguments. It checks loopback-only exposure before and after. It creates missing objects without adopting existing ones, and refuses foreign, unreadable or auth-bearing configuration. Running it again against an exact matching install writes nothing. A configuration change rolls the Pod and discards the cache contents.

### Smoke test

The smoke test runs the install lifecycle in a generated disposable namespace and removes only the objects it created.

```sh
OFFSCREEN_REDIS_ENSURE=authorized OFFSCREEN_REDIS_SMOKE_DISPOSABLE=confirmed infra/verification/smoke/redis/smoke.sh
```

Expected: a JSON result with `"ok":true`. If the Redis Pod stays unready, read its events and stop. Never publish Redis on a host port.

### Recover from a pending record

Each context has one lock and one pending record:

- `~/.local/state/offscreen-rpg/platform-locks/kind-offscreen-release-redis.lock`
- `~/.local/state/offscreen-rpg/platform-locks/kind-offscreen-release-redis.pending`

When a Helm or kubectl step has an unclear outcome, the pending record stays, and every later `ensure` or smoke in that context refuses. No command clears it. Recovery is manual and needs the owner's review:

1. Read the pending record. Note the namespace, its UID, the operation ID and the receipt detail. Do not delete the record first.
2. Inspect the live objects it names, read-only.
3. A disposable smoke namespace may be deleted only when its name is `offscreen-redis-proof-` followed by exactly 32 hexadecimal characters, and only with its recorded UID as a precondition. Never delete any other namespace in this procedure.
4. Remove the pending record only after the owner has confirmed the reconciled state.
