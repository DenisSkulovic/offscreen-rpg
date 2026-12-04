# CACHE-D01 | Redis and caching renewal

**Current author proposal:** [E1 native Redis target](E1-DRAFT.md). Native 6.4.0 transport decision supported by owner-run 4/4 probes; independent defense, ratification and remaining integration qualification are separate.

**Standing:** owner-selected Design investigation, 2026-12-04; not ratified, Ready or commissioned. **Existing workspace:** `packages/foundation/cache` (`@offscreen/cache`). **Kind:** renewal. Selection baseline `8925815edbfb8399cd13e1d502f4c35eee1d60d9`; re-read current main before design work.

## Owner intent

Redis is a first-class foundation of this repository, alongside PostgreSQL and object storage. Make it readily available to ordinary development and future deployable workloads. Start with native Redis client and conventional cache-aside usage, not a bespoke caching framework. First-class does not mean every request depends on Redis or every Redis use is a cache.

## Scope and decisions

- Inspect the existing six public entrypoints, memory/tiered stores, codecs, connection/executor, breaker, single-flight and bulkhead; identify real requirements versus accidental complexity. Assess the installed client and maintained alternatives without preselecting a replacement.
- Decide the smallest useful package surface and whether `cache` remains the correct name or a Redis integration plus local use conventions suffices. Decide ordinary connection ownership, configuration, lifecycle, timeouts, failure behavior and observability using native mechanisms.
- Establish cache-aside, key namespace/tenant isolation, TTL, invalidation, serialization and authoritative-origin conventions. Explicitly distinguish miss, unavailability and stale data where they matter. No authorization bypass, silent stale authority, unbounded commands or unbounded fallback load. Do not build generic L1/L2, locking, pub/sub or rate-limit abstractions without a demonstrated use case.
- Own Redis service configuration requirements for ordinary isolated local development and relevant test deployment; coordinate actual Compose/Helm changes with DEV/INFRA custody. Decide whether an unavailable Redis blocks a workload based on its real semantics. No destructive disposition of existing resources.
- Deliver a small native-first target, exact file/consumer disposition and examples that a future package author can understand. Assign proportionate provider-free/local checks and identify any deferred native proof.

## Existing inputs

- [Cache package](../../../../packages/foundation/cache/README.md), actual manifests, source and tests.
- [Persistence and caching](../../../../docs/technical/platform/persistence-and-caching.md); inspect current Redis infrastructure, Compose, Helm, deployment and config rather than relying on obsolete slot machinery.
- Counterparts: OBJ-D01, DOC-D01, AI-D01 only where a real cache seam is needed. Domain-specific cache keys/invalidation remain with their consumers.

## Working method and authority

Dedicated ChatGPT design owner, to be assigned by the repository owner. Start from the latest published `main`, `AGENTS.md`, `CHATGPT.md`, applicable architecture, design and review rules, and the actual source/test/consumer graph. Establish the ordinary professional solution using current upstream SDK/library documentation and examples before judging inherited machinery. Preserve useful ideas and required guarantees, not necessarily source, names, packages or old proof frameworks. Prefer small native composition and a readable target tree. Resolve consequential choices in this Design before implementation planning; use proportionate review and evidence. Record exact reviewed SHA and any source drift from the previous foundation batch. Coordinate real seams with counterpart owners, not speculative interfaces.

This assignment is investigation and dossier authoring only. No runtime edits, implementation commission, live resource operation, migration, deletion, paid provider call or production exposure. Do not edit the previous batch's active source or shared implementation files. Preserve actual existing obligations and distinguish design selection from construction and qualification. The next milestone is a compact target proposal, ownership/source map, justified choices and proportionate acceptance boundary for owner ratification.
