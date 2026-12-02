# LIB-E1-R02R | Namespace configuration and detached composition (corrective batch 2)

**Status:** DONE (source-accepted; native NOT RUN). Commissioned by owner (FPC-D02 corrective batch 2, 2026-11-30; owner waived the Cursor-only selection for this session and directed Claude Code execution). **Baseline:** `07c6ce909b1d99b3337d6227ad4e49ac97d8d396`. Branch `change/lib-e1-r02r-namespace-composition`; target `implementation/library-and-workbench`. Package `packages/domain/library`. Corrections under settled architecture; R02–R03 joins and receipts preserved.

## T01 | Correct namespace ownership uniqueness
Read: src/internal/namespace.ts (createNamespaceResolver ownership sets), src/server/service.ts (createLibraryService), SCHEMA.md §2 private namespace-binding rule.
- Replace independent ownedDeployments/ownedBuckets sets with uniqueness over the exact (deploymentId,bucket) pair. Keep unique scope IDs and exact descriptor binding. Multiple scopes on one deployment with distinct buckets MUST be accepted; duplicate deployment/bucket pair MUST refuse.
- Validate each configured descriptor synchronously at construction without constructing origin clients or doing unnecessary I/O.
- Deeply detach configuration at composition: each namespace descriptor and credential object; executor ID and absolute deadline; each stopped-executor receipt and the receipt array. Freeze the detached data, not caller-owned objects. Injected database/authority functions remain trusted capabilities.
- Validate required authority methods once under CONTRACT §5.1; no permissive default.

## T02 | Discriminating offline proof
Extend test/namespace.test.mjs and test/service-lifetime.test.mjs: three scopes/one deployment/three buckets accepted; duplicate pair refused; mutating the original credential object after construction leaves captured routing credentials unchanged; mutating the original stopped-executor receipt after construction gives no new recovery authority; mutating original mission and history binding objects after binding: the authority actually receives the original detached values. A test MUST positively show the authority callback was reached before asserting detached equality (a refusal before authority execution is not evidence). The five-concurrent-public-operation proof stays assigned to LIB-E1-12; keep existing resolver-level proof.

Out of scope: R03R, R04, R05, R06, LIB-E1-12, native infra.
