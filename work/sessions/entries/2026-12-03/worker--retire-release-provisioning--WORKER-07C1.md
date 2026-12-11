# WORKER-07C1 | Retire obsolete release worker provisioning

**Baseline:** `68aaaa47a048751c6d579045dc3b43aad5847a05`.

**Decision:** Remove legacy release control/executor/relay Helm templates, profile commands, install provisioning, and rollout admission. Refuse implicit full and explicit worker install paths. Preserve canonical `game-worker` qualification, dev renders, and cleanup allowlists.

**Proof:** Five focused `node --test` suites PASS; `bash -n` on `install.sh` PASS. No Kubernetes apply/delete/scale.

**Remaining:** Development topology reconciliation; ordinary three-app full release install; stack-health/playable acceptance for incomplete topology.
