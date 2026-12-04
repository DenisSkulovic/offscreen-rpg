# CACHE-D01 | Native-first Redis design investigation

**Impact-only revalidation:** published main `a2b201ef75e0c94b403b613b0e841d3f8299a4fc`. The Redis and caching section of `.agents/rules/stack-data.md` is byte-identical to the original reviewed baseline; only SQL query conventions changed. All other handoff dependency blobs and the dossier README are unchanged. Original source evidence remains bound to `f2cb74638afd9e74da67c32d34fd752f6d958a3c`. No runtime tests rerun.

**Date:** 2026-12-04. **Reviewed published main:** `f2cb74638afd9e74da67c32d34fd752f6d958a3c`.

Owner assigned dedicated CACHE-D01 ownership, design-only: first-class Redis, professional native usage, challenge inherited abstractions, coordinate development/deployment with the previous batch's active owner, no speculative domain or coordination work.

Author proposed [E1 draft](../../../designs/open/cache/E1-DRAFT.md): keep workspace and official SDK; replace 28-file cache framework with four production files, native command use, optional composition, inline capability-owned cache-aside and native queue bounds plus small caller deadline. Retain source-observed freshness, validation, tenant authorization and bounded fallback principles. No generic L1/L2, coalescing, breaker or bulkhead by default. Keep existing application skeletons unchanged until actual consumers. Offer isolated authenticated disposable Redis services in worktree Compose and dedicated Kind test with bounded memory and no shared legacy cutover.

Evidence: pinned source and manifest inspection, version-matched SDK source and official upstream documentation. All 20 root/workspace manifests inspected; verifier is known external declared consumer. No runtime or behavioral tests run, source sketches not compiled. Local/unpublished worktrees and full source/test reference census not observed. SDK sent-command cancellation limitation and pending-connect shutdown require native discrimination; exact patched image/Helm fit and DEV/INFRA acknowledgement remain open. No independent defense, ratification, Ready, commission, runtime edit, deployment, or deletion.

Next: publish draft, reconcile evidence and counterpart offers, resolve lifecycle gate, obtain independent defense on exact candidate, then seek ratification. Implementation planning follows only after appropriate gates.
