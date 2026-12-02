# LIB-E1-R02 | proof

Baseline `3b83f79ea`. Source SHA: parent of the archive commit on `change/lib-e1-r02-namespace-lifetime`.

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library test` | PASS 197/197 (was 192 after T02; 160 at LIB-E1-11) |
| `pnpm --filter @offscreen/library typecheck` | PASS |

**Delivered:** descriptor `["library.namespace.v1",deploymentId,endpoint,region,bucket,true,""]` with canonical UUID deploymentId, explicit-port HTTP(S) origin, region/bucket validation; deployment/bucket/digest/descriptor compared with trusted config at every resolution and scope-row admission, before handler creation and before permit issuance; duplicate scope/deployment/bucket configs refused; exactly one factory-owned resolver (with `observeOrigin`) threaded to all four use-case modules, operation-level resolvers removed; every public async method wrapped in admission/settlement tracking; synchronous exact capture of mission/history bindings and call arguments; idempotent `close()` sharing one drain promise, refusing new calls, destroying only owned transport.

**Negative (observed):** deploymentId-only change alters digest and resolves `conflict` with zero origin events; scope/bucket/digest mismatches refuse; non-canonical endpoint/region/bucket refuse; proxy, getter and nested-getter inputs refuse with zero trap hits and zero DB/authority calls; closed publication/recovery/reference methods refuse; concurrent close shares one promise; delayed admitted call settles before close resolves; post-capture binding mutation does not change the scope seen by the authority.

**Recorded limitations (NOT claimed closed):**
- NOT RUN: the five-concurrent-operations test through the public `createLibraryService` facade. It needs a seeded SQL store (stage/reservation/candidate rows and `libraryActiveArtifact` pointer; `publication.ts` ~3125–3167). Same behavior is proven at resolver level (`test/service-resolver.test.mjs`: four admitted, fifth `busy`, one handler per scope, same D01 instance on repeat resolve). Candidate for LIB-E1-12/native or R05 fixture authority.
- Weak: post-call argument mutation half of the detached-capture test passes if the authority is never reached; `history()` binding mutation has no dedicated test (same capture code as `mission()`).
- Region character set is a conservative reading of SCHEMA §2 (lowercase alphanumeric/hyphen ≤64 bytes); planner may tighten.
- Executor-context copy is a shallow freeze (`stoppedExecutors` not deep-copied).
- Native PostgreSQL/SeaweedFS proof NOT RUN. Superseded by audit H01/H02/H07: namespace and lifetime acceptance claims of LIB-E1-03..09; historical receipts unchanged.
