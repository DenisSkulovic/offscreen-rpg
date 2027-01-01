# Windows + WSL2

Initial reference: Ubuntu 24.04 x86-64 inside WSL2. Enable Docker Desktop WSL integration for this distribution; keep the checkout in the Linux filesystem. Do not install a second Docker daemon in WSL. Install Git and Bash before cloning.

From the repository root, run `bash infra/host/check.sh`. If system packages are missing, run `bash infra/host/setup.sh --install-system-packages`, which installs them with administrator rights.

Install missing tools using their official instructions; retain compatible existing installations. Reference versions are not universal compatibility guarantees.

| Tool | Reference | Official instructions |
| --- | --- | --- |
| Node | read .node-version | https://nodejs.org/en/download |
| pnpm | read package.json packageManager | https://pnpm.io/installation |
| Kind | 0.33.0 | https://kind.sigs.k8s.io/docs/user/quick-start/ |
| kubectl | 1.37.2 | https://kubernetes.io/docs/tasks/tools/install-kubectl-linux/ |
| Helm | 4.3.3 | https://helm.sh/docs/intro/install/ |
| Docker Desktop | 29.9.3 | https://docs.docker.com/desktop/features/wsl/ |

**Optional: Temporal CLI 1.10.2, only for the native durable-execution tests** (the integration tests of Temporal Payloads, Story Play and the Worker; `scripts/test-services.sh` fetches it). Normal development does not need it; the Compose Temporal dev server is a different artifact.

1. Download the release asset `temporal_cli_1.10.2_linux_amd64.tar.gz` from https://github.com/temporalio/cli/releases/tag/v1.10.2.
2. Verify `sha256:83393382bc386e64e6b18fd62e2f145662e38a130b075c9c71c4ff65eacf7894` with `sha256sum` before extracting. The release `checksums.txt` asset has digest `sha256:6c5404cddbb4dbc7795e55d54f25073f934449104dde0f89e76eb5d962e55632`.
3. Install the `temporal` binary outside the repository.
4. Pass its absolute path as `TEMPORAL_CLI` to the test script.

Reference extracted-binary digest: `sha256:85869e84e4c88e22f82aa85fe723687d7bd3c81f87564e03bfe2ae5cbc141a29`. The test never downloads a server. It refuses a missing binary, or one whose `temporal --version` is not 1.10.2.

**Helm must be of major version 4**; the check refuses another. Get `helm-v4.3.3-linux-amd64.tar.gz` and its `.sha256sum` file from https://get.helm.sh, run `sha256sum --check` on that file, and put the `helm` binary in a directory that comes before any older Helm in PATH.

Choose Linux amd64 binaries inside WSL, verify upstream checksums where available, install in a directory on PATH. Do not blindly replace existing version managers or pipe downloaded code into a shell. Repeat setup and resolve reported failures before proceeding.
