# D08-SA-H01-R | Mixed-inventory namespace race residual

**Status:** SOURCE COMPLETE (focused offline gate PASS); archived before the join. Native and owner acceptance NOT RUN. **Baseline:** `42a8b78bc94de076a443e4e359492985e71ac605`. **Authority:** bounded residual under finding D08-SA-H01; no successor.

**Correction:** `makeD08FencedScale` now calls `identity.check(owner)` after planning and binding, before a no-op or any patch, and requires a present observation of the same bound UID (also equal to the planned inventory UID). Absence, mismatch or ambiguity refuses; no retry, no adoption. All Deployment UID/resourceVersion/replica patch preconditions are retained.

**Paths:** `tools/dev-environments/src/application/dev-lifecycle.mjs`; `tools/dev-environments/test/d08-custody-fence.test.mjs`.

**Proof:** new case replaces the namespace and all Deployments (fresh UIDs, same labels) between the inventory namespace read and list read: refused with `scale-refused:game-web:namespace-uid-changed`, zero patches, registry bytes unchanged; the case fails on the prior source. d08-custody-fence 14/14, d08-lifecycle 52/52, d08-zero-barrier 107/107, d08-joint 11/11, dev-agent-worker 69/69, dev-v2-cli-startup 15/15.

**Limits:** injected model only; a replacement after the confirmation read is covered by the server-side Deployment UID/resourceVersion preconditions, proven offline only.
