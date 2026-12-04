# Windows + WSL2

Initial reference: Ubuntu 24.04 x86-64 inside WSL2. Enable Docker Desktop WSL integration for this distribution; keep the checkout in the Linux filesystem. Do not install a second Docker daemon in WSL. Install Git and Bash before cloning.

From the repository root, run `bash infra/host/check.sh`. If system packages are missing, explicitly authorize `bash infra/host/setup.sh --install-system-packages`. Otherwise setup is read-only and reports missing prerequisites.

Install missing tools using their official instructions; retain compatible existing installations. Reference versions are not universal compatibility guarantees.

| Tool | Reference | Official instructions |
| --- | --- | --- |
| Node | read .node-version | https://nodejs.org/en/download |
| pnpm | read package.json packageManager | https://pnpm.io/installation |
| Kind | 0.33.0 | https://kind.sigs.k8s.io/docs/user/quick-start/ |
| kubectl | 1.37.2 | https://kubernetes.io/docs/tasks/tools/install-kubectl-linux/ |
| Helm | 3.22.1 | https://helm.sh/docs/intro/install/ |
| Tilt | 0.35.2 | https://docs.tilt.dev/install.html |
| Docker Desktop | 29.9.3 | https://docs.docker.com/desktop/features/wsl/ |

**Optional: Temporal CLI 1.10.1, only for the agent durable test specimen** ([agent-foundation](../../../work/changes/open/agent-foundation/README.md), E1-B). It is not needed for normal development; DEV-D01-07's containerized dev server is a different artifact.

1. Download the release asset `temporal_cli_1.10.1_linux_amd64.tar.gz` from https://github.com/temporalio/cli/releases/tag/v1.10.1.
2. Verify `sha256:4c1500e2ce2d4de136e5fe8852d9b7f82eb62f19b6b383b3e0c040519a9d20b1` with `sha256sum` before extracting. The release `checksums.txt` asset has digest `sha256:97a1738fb22375f2a5098a67765dd1015ca7dff9b58f6d50d076bdf50558bf21`.
3. Install the `temporal` binary outside the repository.
4. Pass its absolute path as `TEMPORAL_CLI` to the specimen script.

Reference extracted-binary digest: `sha256:960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a`, recorded at the first install, 2026-12-04. The test never downloads a server. It refuses a missing binary, or one whose `temporal --version` is not 1.10.1.

Choose Linux amd64 binaries inside WSL, verify upstream checksums where available, install in a directory on PATH. Do not blindly replace existing version managers or pipe downloaded code into a shell. Repeat setup and resolve reported failures before proceeding. Node and pnpm pins are checked exactly; other tool versions are reported, not fully certified by the host check.
