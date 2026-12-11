# API-CONF-02 | Rate limits hold across API processes

**Type:** Feature (conformance)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): "proceed", after [API-CONF-01](../2026-12-11--api-conf-01-api-conformance/ISSUE.md), whose open API-29 this builds.

## Outcome

[API-29](../../../../../apps/api/REQUIREMENTS.md#required-behavior) is met: the rate-limit counts are shared through the process Redis, and each process counts alone without it.

## Built

- **One Redis client per process.** `REDIS_URL` is its own setting: alone, it shares the rate-limit counts; with the story settings, it is required, because the hints use it too. `server.ts` opens the client, the story runtime and the limiter use it, and the app closes it at shutdown. The story runtime no longer creates its own client.
- **Shared counts.** `SharedRateLimitStorage` counts each throttler key in Redis with `MULTI` `INCR`, `PEXPIRE NX` and `PTTL`: a fixed window under a hashed key, since the keys carry account ids and client addresses. Without Redis, while it is not connected, or when a count fails (the client's 100 ms command deadline), the throttler's in-memory store counts instead, under the same limits.
- **Grants.** The development `cache` user is also granted `+multi +exec +incr +pexpire +pttl`. The release Redis has no users yet, so the same need is [RDS-7](../../../../../infra/kubernetes/platform/redis/REQUIREMENTS.md#required-behavior) with an expected-failure test.
- **Cache package purpose** names shared counters among the uses of its client.

## Transition

The development tooling refuses an ACL that no longer matches the grants, and it repairs nothing. A checkout set up before this change must regenerate its Redis files once: stop the service, delete `.offscreen-dev-runtime/redis/` and the three `.env.redis.*` files, then run `service redis setup <port>` again ([development Redis](../../../../../infra/development/README.md#optional-redis-service)).

## Evidence

See the merge commit's Evidence trailer. Proved on a real Redis 8.2.11 with exactly the new grants: two clients shared one count, and the `cache` user stayed refused for `KEYS` and `ACL`. Several API replicas in a cluster were not run (NOT RUN).
