# WORKER-07C2 | Retire obsolete development worker provisioning

**Baseline:** `c3e398263dca2459a2ee78f2d236cce876db5870`.

**Decision:** Remove legacy development control/executor/relay Helm templates, profile commands, and active renders. Refuse public `up` / Tilt activation before resource mutation. Preserve canonical `game-worker` qualification, six-identity recovery, and reserve/attach/status/stop.

**Proof:** Focused `node --test` on workloads chart/render/worker-deployment, dev-slot graph, startup refusal, CLI up refusal, and scoped launch recovery tests. No Tilt, apply, or live mutation.

**Remaining:** Development-environment renewal (runnable three-app+ topology), inherited Tiltfile agent/api-foundation conditional tests (blocks absent on integrated branch before this Change).
