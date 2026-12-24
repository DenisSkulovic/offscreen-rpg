# Redis platform requirements

Component requirements of `infra/kubernetes/platform/redis/`, ID prefix `RDS`. **Owns:** the in-cluster cache of the release definition. **Does not own:** what every release meets ([release definition](../../REQUIREMENTS.md)); what the client guarantees and that the cache is never an authority ([`@offscreen/cache`](../../../../packages/foundation/cache/REQUIREMENTS.md)); that an optional cache never fails readiness ([health](../../../../docs/system/observability-and-operability.md#health)). The source map is in the [README](README.md).

## Purpose

Provide Redis to the API and the Worker on any cluster. An environment that uses a managed Redis attaches it as an external service (KUB-4) and does not enable this unit.

## Required behavior

- **RDS-1** One Redis instance at a pinned version, whose major version equals the development cache's ([environment parity](../../../../docs/system/compatibility-and-delivery.md#environment-parity)). (not built)
- **RDS-2** Every connection authenticates as a named user whose password comes from a Secret; the default user is disabled. (not built)
- **RDS-3** Nothing is persisted: no snapshot, no append-only file and no volume. A restart starts empty. (not built)
- **RDS-4** Memory is bounded by a value, and at the bound Redis evicts the least recently used keys instead of refusing writes. (not built)
- **RDS-5** Redis accepts connections only from inside the cluster, and only from the API and the Worker. (not built)
- **RDS-6** The release's `helm test` authenticates and runs `PING`. (not built)
- **RDS-7** The API's user may run the shared rate-limit count, `MULTI`, `EXEC`, `INCR`, `PEXPIRE` and `PTTL` ([API-29](../../../../apps/api/REQUIREMENTS.md#required-behavior)), and no command its process does not use, as the development `cache` user ([development Redis](../../../development/README.md#optional-redis-service)). (not built)

## Not required

- Replication, Sentinel, Redis Cluster or TLS inside the cluster.
