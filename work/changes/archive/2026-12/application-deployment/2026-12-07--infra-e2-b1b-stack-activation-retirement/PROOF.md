# INFRA-E2-B1b | Proof boundary

Proof is source tests only. A real down, real lock, Kind, kubectl or any live check is **NOT RUN** and is not assigned. Before T01, record the pass/fail/skip counts of every check command at the executor base. The known baseline failures are the INF-MOVE-MAP tests in `infra-layout.test.mjs`.

**Stub-PATH harness.** Inline in `stack-lifecycle.test.mjs`, same shape as B1a.
- Create a temp dir with executable stubs `bash`, `kind`, `kubectl`, `docker`, `helm`, `pnpm`. Each appends its argv to `$STUB_LOG` and exits 97.
- Spawn `process.execPath scripts/repo-tools/stack.mjs …` with `env = { PATH: stubDir, STUB_LOG, HOME: tmp, OFFSCREEN_MONITOR_STATE_ROOT: tmp }` and piped stdio, so the run is non-TTY.

## T01

Positives must stay unchanged:
- `stack-lifecycle.test.mjs`: L108 down allowlist only; L151 exactly 11 entries plus `preserveNamespaces`; L165 allowlist refusals; L189 real down re-executes under the lock (fake spawn); L199 fails closed; L208 `down-under-lock` refuses on a failed FD 9 verification before runner or probes; L235 injected-runner down deletes the unchanged allowlist; L257 `destroy.sh` lock.
- The status tests in `stack-run.test.mjs` (L90, L112, L129, L162).
- The down tests in `stack-operation.test.mjs`.

Negatives (all counters 0):
1. **Imported CLI.** `runStackCliArgv(['up'])`, `(['reset', 'kind-offscreen-release'])` and `(['up', 'kind-offscreen-release'])`, with counting `runner`, `collectProbes` and `spawnSync`, and `OFFSCREEN_MONITOR_STATE_ROOT` set to a temp dir. Each returns exit 2, with zero calls and zero operation records.
2. **Imported plan.** `buildStackPlan({ command: 'up' | 'reset', probes: healthyProbes(), observation, confirmation: 'kind-offscreen-release' })` returns `{ ok: false, exitCode: 2, commands: [] }`. `runPlannedCommand('up' | 'reset', …)` makes zero runner calls (existing `stack-run.test.mjs` L64).
3. **Direct, non-TTY.** Through the harness, `stack.mjs up` and `stack.mjs reset kind-offscreen-release` exit 2, stderr matches `/retired/`, and there is no stub log.
4. **Direct, TTY.** If `/usr/bin/script` exists, run `script -qec "<execPath> <stack.mjs> up" /dev/null` with the stub `PATH` (call `script` by absolute path). It must exit 2 with no stub log. Otherwise use `test.skip` with the reason "no pty tool". Either way, also assert that `stack-dashboard.mjs` is absent and that `stack.mjs` contains neither `isTTY` nor an import of `stack-dashboard`.
5. **Resource keys.** `owned-app-resources.json` has no `clusterUp`, `clusterReset`, `releasePlatformEnsure` or `releaseInstall`.

## T02

- Negative: `runOffscreenCli(['release', 'up'])` returns exit 2 with `calls.run` and `calls.probe` empty.
- Positive: `release down` and `release status --json` delegate the same argv as before.
- Acceptance: the cold execute case gives `commands` `[]`, the report text has no `stack:up`, and the existing warm case still gives `[['pnpm','dev']]`.

## Closure gate

```bash
git grep -nE "stack-dashboard|shouldUseStackDashboard|runStackDashboard|emitStackProgress|readWarmStackObservation|clusterUp|clusterReset|releasePlatformEnsure|releaseInstall" -- ':!work/**' ':!evidence/**'
git grep -nE "stack:up|stack:reset|release up" -- ':!work/**' ':!evidence/**'
git diff --check
```

Expected:
- The first search returns hits only in the T01 negative assertions.
- The second returns hits only in these places:
  - the FORBIDDEN lists (`root-command-surface.test.mjs`, `infra-layout.test.mjs` L57);
  - the T02 negative test;
  - the `infra/README.md` Refused bullet that states these are rejected;
  - `fresh-clone-bootstrap-design-history.md`;
  - `local-developer-platform.md` L43 (reported NO-OP);
  - `repair-docker-desktop.ps1` L69 (held with `infra:repair`, §4; record it as a residual).

## Receipt shape

Per task:
- diff stat;
- check commands and their counts against the baseline;
- each negative result, including whether the TTY case ran or was skipped and why;
- closure output.

Native and live checks are NOT RUN. The Change is Done only at source scope.
