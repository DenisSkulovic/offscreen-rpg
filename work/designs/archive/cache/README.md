# CACHE-D01 | Redis and caching renewal

**Closed 2026-12-04 (archived):** Constructed and integrated at source scope 2026-12-04 (`ce7650b27`); real Redis/ACL/TLS NOT RUN. Residual obligations are owned by [Foundation Wave II closure obligations](../../../../docs/technical/platform/verification-programmes.md#foundation-wave-ii-closure-obligations-2026-12-04). The text below is the dossier as it stood at closure.

**Current accepted target:** [E1 native Redis](E1-DRAFT.md), owner-ratified at `35c2b38ed7c171ad0f18c607c877555c560a107c` after [independent pass 01](committee/pass-01.md). [Construction planning](CONSTRUCTION-PLAN.md) is the current route; packet readiness, commission and qualification remain separate.

**Standing:** owner-ratified bounded E1 architecture, 2026-12-04; implementation planning authorized. CACHE-D01-01 READY for source construction; not commissioned; DEV/INFRA realization and activation held. **Existing workspace:** `packages/foundation/cache` (`@offscreen/cache`). **Kind:** renewal. Selection baseline `8925815edbfb8399cd13e1d502f4c35eee1d60d9`; re-read current main before design work.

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

Dedicated ChatGPT design and planning owner, assigned by the repository owner. Start from the latest published `main`, `AGENTS.md`, `CHATGPT.md`, applicable architecture, design and review rules, and the actual source/test/consumer graph. Establish the ordinary professional solution using current upstream SDK/library documentation and examples before judging inherited machinery. Preserve useful ideas and required guarantees, not necessarily source, names, packages or old proof frameworks. Prefer small native composition and a readable target tree. Resolve consequential choices in this Design before implementation planning; use proportionate review and evidence. Record exact reviewed SHA and any source drift from the previous foundation batch. Coordinate real seams with counterpart owners, not speculative interfaces.

This assignment now includes implementation planning for the exact ratified scope. No runtime edits, implementation commission, live resource operation, migration, deletion, paid provider call or production exposure. Preserve previous batch source and shared-file custody; coordinate actual interfaces with the responsible owners. Current package packet: [CACHE-D01-01](../../../changes/archive/2026-12/other/2026-12-04--cache-d01-01-native-cache/CHANGE.md), PROPOSED / READY for source construction, not commissioned. Targeted reference/test disposition complete; isolated exact dependency/advisory check PASS (owner-reported). [Focused pass 02](../../../changes/archive/2026-12/other/2026-12-04--cache-d01-01-native-cache/READINESS-REVIEW-PASS-02.md) resolved H01; verify exact source/reference census and shared custody before commission; actual workspace lock check during T05. Infrastructure construction and actual qualification remain separately held.
