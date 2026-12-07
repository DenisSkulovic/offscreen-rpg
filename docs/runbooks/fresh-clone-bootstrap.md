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

Build, migration and rollout on the dedicated Kind cluster are in [deployment-testing.md](deployment-testing.md) and [infra/clusters/README.md](../../infra/clusters/README.md). They need separate authorization and are native NOT RUN.

## Legacy Kind bootstrap

The former Kind bootstrap (direct `infra-cli.mjs up|status` steps, readiness assertion and optional Redis and RabbitMQ platform services) is legacy and is not a setup route. Its text is at [the planning-base revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/fresh-clone-bootstrap.md). Recovery commands for existing legacy clusters are in [infra/README.md](../../infra/README.md#recovery-only-navigation).

## Failure and acceptance boundaries

Stop on an unexpected nonzero exit, refusal or partial state; preserve receipts and do not retry blindly. Acceptance is separate from routine bootstrap: see [bootstrap acceptance](fresh-clone-bootstrap-acceptance.md) for the owner-operated proof and deferred items. The 26 November 2026 acceptance receipts for the former Kind bootstrap stay in Git at the revision linked above.
