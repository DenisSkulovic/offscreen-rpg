# LIB-E1-R02R | proof

Baseline `07c6ce909`. Source SHA: parent of the archive commit on `change/lib-e1-r02r-namespace-composition`.

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library test` | PASS 224/224 (218 at R03) |
| `pnpm --filter @offscreen/library typecheck` | PASS |

**Delivered:** uniqueness over exact (deploymentId,bucket) pair and scope ID; synchronous construction-time descriptor validation with no clients; deep-detached frozen namespace/credential/executor/stopped-receipt data (`detachNamespaceConfigs`, `detachExecutor`); required authority methods (11) validated once at construction.

**Negative/positive (observed):** three scopes/one deployment/three buckets accepted; duplicate pair and duplicate scope refuse `conflict`; non-canonical config refuses at construction with zero origin events; mutated original credentials do not change the Authorization header seen by a loopback origin (origin reached); mission/history authority callback reached (count>0) and received original unmutated scope/view; missing authority method refuses.

**Recorded limitations:** stopped-executor detachment is proven via `detachExecutor` (frozen, distinct array, unchanged after mutation), not by driving an end-to-end recovery call; the required authority-method list was taken from the `AuthorityPort` type, not re-read from CONTRACT §5.1; a missing `stoppedExecutors` is treated as `[]`. Five-concurrent public-facade proof stays with LIB-E1-12. Native NOT RUN. Replaced the obsolete test that refused same-deployment distinct-bucket configs.
