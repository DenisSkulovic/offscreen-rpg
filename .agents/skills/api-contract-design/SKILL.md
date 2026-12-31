---
name: api-contract-design
description: 'Use when designing or reviewing a consequential HTTP or client-server contract: resource or command lifecycle, errors and retries, pagination, caching headers, streaming or compatibility. Not for internal package interfaces (architecture-boundary-review).'
---

# API and network contract design

**Trigger:** an important API endpoint or protocol change, new provider/client integration, long-running command, pagination, versioning, cache behavior, SSE/WebSocket or request failure semantics. Not a routine field rename.

The conventions of the project for HTTP and errors: the rules for server code and for routes under [What to load](../../project/PROJECT.md#what-to-load).

1. Read the relevant approved **product action** and technical owner, then the route's current contract and its neighbours' ([What to load](../../project/PROJECT.md#what-to-load) says where they are written) for consistency, its controller, consumer and application operation from the [documents](../../project/PROJECT.md#places). Code is evidence, not permission to rewrite intended semantics.
2. Activate the appropriate sections of [API and network contracts](../../knowledge/api-and-network-contracts.md). For ownership/privacy add [security](../../knowledge/security-and-trust.md) _only_ if that boundary matters. Compare resource REST, command HTTP, typed RPC, GraphQL or event interfaces based on real consumer needs.
3. Define resource/business intent identity, HTTP/wire semantics, what success/acceptance actually proves, timeouts/cancellation, conditional writes, idempotency and permitted retries. Identify at least one plausible alternative and which constraint would reverse the design.
4. Specify request/response/error shape, serialization (time, null, money, versions), authz scope, pagination/streaming/cache semantics, rolling upgrade compatibility and reasonable resource bounds. Do not invent an API-wide versioning system for a small change.
5. Produce a compact acceptance/consumer contract, including success, denied/conflict, stale/duplicate, and one transport/proxy-related case if material.
6. Hand off to a developer only after the changed technical specification is approved as the baseline. No code editing, live provider calls, database reset or server startup in a design or review role.

**Output:** `consumer outcome | options and criteria | authoritative operation | wire/status/lifecycle | compatibility and security | one falsifying test | source anchors and remaining decision`.
