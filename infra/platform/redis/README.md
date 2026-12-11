# Redis platform

Requirements: the target set is the [Redis platform](../../kubernetes/platform/redis/REQUIREMENTS.md); conformance replaces this source.

Optional disposable Redis instance for Kubernetes, part of the infrastructure toolkit: its chart, installer, readiness observer and recovery fence. Operation is [below](#operating). The cache client contract belongs to [`@offscreen/cache`](../../../packages/foundation/cache/README.md); daily development uses the Compose Redis of [infra/development](../../development/README.md#requirements).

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
