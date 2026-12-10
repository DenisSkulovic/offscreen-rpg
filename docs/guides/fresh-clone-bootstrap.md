# Fresh-clone workstation bootstrap

Start here to prepare a Windows + WSL2 (Ubuntu 24.04 x86-64) workstation for development. Native Linux and macOS host preparation are NOT IMPLEMENTED. Source-only work does not require Docker or a cluster.

## 1. Host and dependencies

Run from the intended clone/worktree root. Confirm the assigned branch, HEAD and target before any mutation. Read [host prerequisites](../../infra/host/README.md).

```bash
bash infra/host/check.sh
pnpm install --frozen-lockfile
```

Run the second command only after the host check succeeds. If blocked, follow the reported WSL preparation instructions and repeat the check. Docker Desktop/WSL configuration and `bash infra/host/setup.sh --install-system-packages` require explicit owner authorization; do not self-authorize privilege escalation or replace existing tools silently.


## 2. Development

Follow [development.md](development.md#first-time-in-a-checkout). The steps are not copied here.

## 3. Deployment testing

Build, migration and rollout on the dedicated Kind cluster are in [deployment-testing.md](../runbooks/deployment-testing.md) and [infra/clusters/README.md](../../infra/clusters/README.md). They need separate authorization and are native NOT RUN.

## Failure and acceptance boundaries

Stop on an unexpected nonzero exit, refusal or partial state; preserve receipts and do not retry blindly. Acceptance is separate from routine bootstrap. The 26 November 2026 receipts for an earlier Kind bootstrap are historical evidence: [acceptance record](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/docs/runbooks/fresh-clone-bootstrap-acceptance.md). Recovery commands for an existing release cluster are in [infra/README.md](../../infra/README.md#recovery-only-navigation).
