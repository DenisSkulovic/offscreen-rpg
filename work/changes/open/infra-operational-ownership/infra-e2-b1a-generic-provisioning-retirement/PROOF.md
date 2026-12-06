# INFRA-E2-B1a | Proof boundary

Proof here is source tests only: `node --test` with injected runners and stubbed host commands. Native, cluster, Docker, Helm and live-proof checks are **NOT RUN** and are not assigned to this Change. The design-level native qualification stays with D; this Change makes no claim about it.

**Baseline first.** Before T01, at the executor base, run every check command below and record its pass/fail/skip counts. Known baseline failures are the `infra-layout.test.mjs` tests that read the absent `INF-MOVE-MAP.json` and `INF-PARALLEL.md`. After each task, an unrelated test must not change from its baseline result.

**Stub-PATH harness.** This harness is inline in each test file that needs it. It is not a shared module.
- Create a temp dir containing executable stubs named `kind`, `kubectl`, `docker`, `helm`, `pnpm` and `bash`. Each stub appends its argv to `$STUB_LOG` and exits 97.
- Spawn `process.execPath <script> …` with `env = { PATH: stubDir, STUB_LOG, HOME: tmp, OFFSCREEN_MONITOR_STATE_ROOT: tmp }`.
- Assert: the expected exit code; no `STUB_LOG` file; no files under `tmp` other than the log location.

If the implementation regresses, the stubs absorb the calls, so no real tool can run.

## T01

The positives are the existing persistence, outage, resources, signals, health and developer tests, unchanged.

Negatives:
1. `parseProofCli(['node','proof.mjs','partial-install','dev','kind-offscreen-dev'])` returns `{ ok: false, reason: 'unknown-gate' }`.
2. `main(argv, env)` with that argv and both authorization envs set returns 2. The count of `<repo>/.offscreen/verification/observability-*` directories is the same before and after.
3. `runLiveProof({ gate: 'partial-install', profile: 'dev', context: 'kind-offscreen-dev' }, deps)` returns `reasonCode: 'gate-not-implemented'`. `deps` carries counters for `captureIdentity`, `observe` and `classifyAdmission` and a spy `custody`. All counters are 0 and no evidence directory is created.
4. `runProofOperationSession({ gate: 'partial-install', … })` with counting deps returns not-implemented. Identity, lock, wrapper, quota, pending-write and spawn counters are all 0.
5. `refuseProofInvocation({ gate: 'partial-install', … })` returns `unknown-gate`.
6. `partial-install.mjs` does not exist, and no tracked file imports it. This closes review-1 H2: the effect-capable admission, Helm-wrapper, quota and dispatcher helpers are gone with the module, so no refusal API remains.

## T02

`tools/verification/suites/infra/adapter.test.mjs` "never runs provisioning" passes unchanged. `git grep -n "provisioning\.mjs" -- ':!work/**' ':!evidence/**'` returns only that test.

## T03

Positive: status tests for an absent cluster, an unreadable cluster, and ready / not-ready services on both profiles pass. `--help` exits 0 with zero host calls.

Negatives, each asserting zero `run` and zero `runner` calls and zero operation records under a temp `OFFSCREEN_MONITOR_STATE_ROOT`:
1. Parser: `up` and `plan` × `dev`/`release` × `none`/`core`/`all`/`postgres,redis` → `{ ok: false, exitCode: 2 }`.
2. `runInfraCliArgv` with the same matrix → exit 2.
3. `dispatchInfraCli({ ok: true, command: 'up' | 'plan' | 'bogus', profileId, services: 'none' }, { run, runner })` → exit 2. There is no fall-through to status.
4. The module namespace has no `runInfraUp`, `buildInfraEnsurePreview`, `DEV_CLUSTER_CLI` or `RELEASE_CLUSTER_UP`.
5. Direct executable via the stub-PATH harness: `infra-cli.mjs up --env dev --services none` and `plan --env release --services core` → exit 2, empty stdout, stderr matches `/unknown command/`, no stub log.

## T04

- `platform-plan.test.mjs` selection cases pass, and the export-absence assertions pass.
- `verify.test.mjs` passes the CL-03/PL-01/PL-02 untiered rows, PL-03 mapped to `platform-plan`, and the all-suite-files-exist check.
- `infra-layout.test.mjs` shows only the baseline failures.

## T05

Positive: `platform status <env> [--services S] [--json]` delegates the same argv as before. `cluster list|status` is unchanged.

Negatives, each asserting exit 2 with `calls.run` and `calls.probe` both empty:
- `cluster start dev|release`;
- `platform plan|up dev|release` with `--services none|core|all`;
- `platform up dev --json`.

The root surface test forbids `infra:up` and `infra:plan`, and no root script resolves to `infra-cli.mjs up|plan`.

## Closure gate

The parent runs this at the T07 end:

```bash
git grep -nE "runInfraUp|buildInfraEnsurePreview|buildPlatformPlan|runPlatformPlan|corePhases|defaultPlatformRunner|runProvisioning|buildProvisioningChecks|runPartialInstallProof|runIsolatedPartialInstallProof|sourceEnablesE2|infra-progress|clusterStart" -- ':!work/**' ':!evidence/**'
git grep -nE "infra:up|infra:plan|infra-cli\.mjs (up|plan)|cluster start|platform (plan|up)|environments/dev/platform|provisioning\.mjs|partial-install" -- ':!work/**' ':!evidence/**'
git diff --check
```

Expected:
- The first search returns nothing.
- The second search returns hits only in these places:
  - `root-command-surface.test.mjs` (FORBIDDEN);
  - the T01/T03/T05 negative tests;
  - `docs/runbooks/fresh-clone-bootstrap-design-history.md` (historical);
  - the historical-evidence sentence in `observability-native-infrastructure.md` L184;
  - the false positive "cluster startup" in `developer-environments.md` L80;
  - SHA-link URLs.
- Rerun all task checks and the link check on the edited pages.

## Receipt shape

Per task:
- diff stat;
- each command with its pass/fail/skip counts against the baseline;
- the negative results;
- closure search output;
- any SOURCE-MAP mismatch.

Every native or live item is recorded as NOT RUN. The Change closes at source scope only.
