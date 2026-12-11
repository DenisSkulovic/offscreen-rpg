# API-CONF-01 | The API meets its requirement set

**Type:** Feature (conformance)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): "continue, decisively", after [API-REQ-01](../2026-12-11--api-req-01-api-requirements/ISSUE.md).

## Outcome

`apps/api` meets its [requirement set](../../../../../apps/api/REQUIREMENTS.md) except API-29, API-31 and API-68, whose expected-failure tests remain.

## Built

- **API-16, API-17:** `AuthGuard` is the global guard; the probes are `@Public()`. Controllers no longer name it.
- **API-27, API-28, API-45:** `@nestjs/throttler` 6.8.0 as the second global guard, counted by account when signed in and by client address otherwise; story creation and Storyteller commands (`@StoryWork()`) have their own limits per account and per address across those routes; the three Better Auth routes are limited per address through the same storage. A refusal is `429` `rate_limited` with `Retry-After`.
- **API-30:** `API_TRUSTED_PROXY_HOPS` (default 0; 1 in the release chart) sets Express `trust proxy`; the client address Better Auth sees comes from it.
- **API-11, API-41, API-42, API-47:** a server-generated `X-Request-Id` on every response and as `requestId` in every Problem Details body; the Origin and the auth mount's shutdown refusals are Problem Details.
- **API-51:** the request span joins the request's `traceparent`; `tracestate` and `baggage` are not read. Joined spans are admitted for export.
- **API-57, API-60, API-65:** signal handling replaces `enableShutdownHooks`: Nest's ordered close bounded by a 20 s drain deadline, nonzero exit when forced; an unhandled rejection or exception writes one fixed record and exits nonzero. The development Collector admits the two new log messages.
- **API-64:** server timeouts 10 s (headers), 30 s (request), 65 s (keep-alive).

## Requirements corrected in place

- **API-21:** the concealed `404` bodies are identical apart from the request id that D5 put in every error body.
- **API-57:** the propagation delay before shutdown is the workload's pre-stop delay ([workloads](../../../../../infra/workloads/README.md#required-behavior), accepted with WEB-REQ-01), not a second delay in the API; the API's part is readiness off and the listener closing.
- **API-66:** the per-process stream limit is Story Play's (20 per process, 2 per user per story); the API's part is answering `429` with `Retry-After`.

## Not built

- **API-29 (shared count across replicas):** needs `incr`, `pexpire` and `pttl` granted to the `cache` Redis user in development and release. The development setup verifies `users.acl` byte for byte against the grants, so the change makes every existing checkout's Redis refuse until its setup is rerun; it was not made as a side effect here. Recorded as a README known gap.
- **API-31:** the server-minted launch id is a Story Play change.
- **API-68:** waits for the Authn display settings (AN-54 to AN-56) and a designed route.

## Evidence

See the merge commit's Evidence trailer. Real process signals, the release chart on a cluster and the Gateway's own timeouts were not exercised (NOT RUN).
