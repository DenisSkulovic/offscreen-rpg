# Worker and Temporal renewal | design checkpoint

**Owner direction:** Review the surviving worker skeleton, understand the end state and evolve it deliberately. Start with the Temporal foundation; preserve designs in their dossier folders and deliver a Python helper for owner application/publication. No source implementation, live operations or provider spend commissioned.

**Observed:** Worker is beyond the initial husk: inactive and native temporal-probe roles, startup/health/drain and provider-free recovery tests. Production role starts a single Worker; two verification harnesses actually use restartable Worker generations with a retained Client. `client.ts` already contains `namespaceRefusal`, contrary to the earlier guidance.

**Proposed, not ratified:** Keep one package with distinct Client and one-shot Worker entrypoints, native options and explicit connection custody. Migrate app and verification consumers before retiring the legacy host. Preserve exact-run recovery, custody and namespace checks, unsafe-release protection and current timing during migration. Keep a curated client-safe root after migration; no speculative transports or product work.

**Artifacts:** [TMP-D01 design](../../../designs/archive/temporal-runtime/DESIGN.md), [WRK-D01 review](../../../designs/archive/worker-pod/REVIEW.md). Reviewed remote main `811a757af9a96dd31d7e787436a4ad3643c728b4`. Source/runtime tests not rerun. Local dirty paths not observable. Pinned SDK disposal and exact consumer census remain outstanding. Publication of the candidate is not ratification or implementation authority.

**Next:** Establish pinned SDK native lifecycle details, ratify the bounded architecture, prepare TMP-01 with discriminating proof; return to worker app evolution after the foundation seam is resolved.
