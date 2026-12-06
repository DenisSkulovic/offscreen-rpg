# INFRA-E2-B1a | Source map

Inspected at `3a23a33037b8d5906a6ca857305ff316bca10c31`. No `infra/`, `scripts/`, `tools/`, `docs/` or `package.json` change between the ratification revision `5c717fa72` and the planning base (`git diff --stat 5c717fa72 HEAD -- infra scripts tools package.json docs` is empty).

## Caller closure search (tracked source, excluding `work/` and `evidence/`)

```bash
git grep -n "infra-cli\.mjs\|infra:up\|infra:plan\|'infra', 'environments'" -- '*.mjs' '*.js' '*.ts' '*.json' '*.sh' '*.py' '*.ps1' '*.yml' Tiltfile
git grep -n "platform-plan" -- '*.mjs' '*.js' '*.ts' '*.json' '*.sh'
git grep -n "environments/dev/\|dev/platform\.mjs"
git grep -n "provisioning\.mjs\|runProvisioning\|buildProvisioningChecks\|evaluate\(Rabbitmq\|Observability\)ProvisioningEnsure"
git grep -n "partial-install\|partialInstall\|PartialInstall\|sourceEnablesE2\|e2Enabled"
git grep -n "infra-progress\|infra-cli-operation\|infra\.up\."
for s in corePhases runEnsurePreflight buildPlatformPlan runPlatformPlan defaultPlatformRunner redactPlatformReceipt platformRunnerSpawnTimeout readMemoryMiBFixture assertPlatformMemoryGate runChartRenderPreflight runGatewayInstallPreflight; do git grep -ln "\b$s\b" -- '*.mjs'; done
```

Results. The only production importers of the retired code are those listed below. No CI workflow, Turbo task, shell or Python file invokes `infra-cli.mjs up|plan`, `provisioning.mjs` or `dev/platform.mjs`; `.github/workflows/code.yml` L115 runs only `infra/development`, the native-chart tests and the native-artifact tests. `tools/verification/suites/infra/{manifest,adapter}.mjs` select neither provisioning nor `platform-plan`.

| Caller → callee | Fact at base | Disposition |
|---|---|---|
| `package.json` L58–59 → `infra-cli.mjs plan\|up` | root aliases; L60 `infra:status` | delete L58–59; keep L60 |
| `scripts/repo-tools/root-command-surface.test.mjs` REQUIRED L34–35 | asserts both aliases exist | move both to FORBIDDEN (L41–63) |
| `scripts/repo-tools/offscreen.mjs` HELP.root L33–34, HELP.cluster L48–57, HELP.platform L58–62, `clusterStart` L224–244, `cluster start` L324–327, `platform` case L330–349 | `cluster start` observes, then delegates `infra up --services none`; `platform plan\|up\|status` delegate after `parsePlatformServiceSelection` (L7) | `platform` accepts `status` only; `cluster` accepts `list\|status` only; delete `clusterStart`; refuse before `observeAll`/`delegate` |
| `infra/verification/smoke/observability/partial-install.mjs::publicEnsureArgv` L539–540 | builds `pnpm infra:up --env dev --services observability --json` | delete file (OBS §13) |
| `infra/verification/provisioning.mjs` L262 | `buildProvisioningChecks` L200–297 spawns `infra-cli.mjs up` per service after cluster observation; `runProvisioning` L299 creates the report directory at L315–316; direct CLI L346+ | delete file and test |
| `infra/environments/infra-presentation.test.mjs` L3 | only consumer of `buildInfraEnsurePreview` | delete plan/up tests |
| `infra/verification/diagnostic-live.mjs` L10–16 | imports `verifyClusterNodesReady`, `verifyReleaseLocalPathProvisioner` (no `wait`; L221/L223), `observeSelectedServiceState`, `parsePlatformServiceSelection` | keep; `wait` option becomes unused |
| `infra/platform/observability/tests/install.test.mjs` L27 | imports `observabilityReadinessToServiceState` (L458) | keep |
| `infra/verification/diagnostic.mjs` L5, L299, L301 | imports `OPTIONAL_EXCLUDED_SERVICES`; allowlists `provisioning.test.mjs`, `infra-cli-operation.test.mjs` | keep L5; delete L299, L301 |
| `infra/environments/infra-presentation.mjs` L4 | `PLATFORM_SERVICE_CATALOG` | keep |
| `infra/environments/dev/platform.mjs` (34 lines) | only importer of `redactPlatformReceipt`; plan/ensure CLI | delete file |
| `scripts/repo-tools/infra-layout.test.mjs` L33 | `'infra/environments/dev/'` in `ALLOWED_DESTINATION_ROOTS` (used only by `destinationRoot` → `assertAllowedDestinations` over the absent INF-MOVE-MAP; that test already fails at base) | delete L33. Keep L70–71 (historical `from` path) and L953 (`proof.mjs`) with its proof-file list |
| `infra/verification/verify.mjs` L42–57, L190–195, L214–219 | suite `platform-plan`; CL-03/PL-01–03 tier SOURCE mapped to it | see TASKS T04 |
| `tools/verification/suites/infra/adapter.test.mjs` L55–69 | negative: infra verify never runs `provisioning.mjs` | keep unchanged |

## Retained read and helper surface (B2 boundary)

- `infra-cli.mjs` L11 `statusObjectStorage`, L19 `observeGatewayStatus`; `platform-plan.mjs` L23 `loadVerifiedPins`. After T04 the planner no longer imports `loadVerifiedPins`. B2 still keeps the gateway and seaweedfs read exports that `infra-cli.mjs` uses.
- `tools/verification/resources/postgres/docker.mjs` L8 → `infra/verification/diagnostic-engine.mjs::runCommand`: unchanged.
- `infra/monitoring/operation-entrypoint.mjs::runTrackedEntrypoint`: still used by `stack.mjs` and `verify.mjs`. Only the `infra-cli.mjs` import (L30) goes.
- `infra-cli.mjs` `isMain` L1117–1124 compares `process.argv[1]` with the module path. Tests import the module and never spawn it, except the T03 direct-executable negative, which spawns it on purpose with a stub `PATH`.

## infra-cli.mjs symbol disposition

Keep: `parseInfraCliArgs` (status only), `buildInfraCliHelp` (status only), `inventoryKindClusters`, `verifyClusterNodesReady` and `verifyReleaseLocalPathProvisioner` (drop the `wait` option and its branches L357–371, L411–427), `observabilityReadinessToServiceState`, the private observers L504–700, `observeSelectedServiceState`, `runInfraStatus` L925, `dispatchInfraCli` (positive admission), `usage`, `runInfraCliArgv` (no tracking branch), `isMain`.
Delete: `DEV_CLUSTER_CLI`, `RELEASE_CLUSTER_UP` L41–48, `buildInfraEnsurePreview` L708–738, `runInfraUp` L751–916, the `up` tracked branch L1090–1112, and imports that become unused (`buildPlatformPlan`, `runPlatformPlan`, `defaultPlatformRunner`, `runTrackedEntrypoint`, `infra-progress.mjs`, and any others).
Delete file `infra/environments/infra-progress.mjs`: its only importers are `infra-cli.mjs` L35 and `platform-plan.mjs` L22.

## platform-plan.mjs slice

Keep: L1–5 (as still needed), `REPO_ROOT` L35, `OPTIONAL_EXCLUDED_SERVICES` L37–41, `PLATFORM_SERVICE_CATALOG` L44–52, `SELECTION_ALIASES`, `DEV_SUPPORTED_SERVICES`, `supportedServicesForProfile` L139, `coreServicesForProfile` L152, `parsePlatformServiceSelection` L164–275, and the `PlatformRefusal` typedef.
Delete: L65–137 (install paths, ensure env markers, phase/plan/receipt typedefs) and L277–1111 (`deriveExcludedOptional` through `readMemoryMiBFixture`, including `corePhases` L296 and the auto-generated `OFFSCREEN_DEV_CNPG_ENSURE` marker at L114–116).

## OBS partial-install anchors (§13 list re-verified)

`proof.mjs`: import L27; `sourceEnablesE2` import L18; branch L77–91; `runPartialInstall` dep L137–140; usage L152; `createEvidenceDirectory` L92.
`proof-host.mjs`: `PROOF_GATES` L34; `GATE_WORK_MS` L45; `GATE_RESERVE_MS` L55; `DISRUPTION_GATES` L72; `sourceEnablesE2` L191–195; `IMPLEMENTED_GATES` L283; `e2Enabled` doc L747 and admission L782–795; `receiptCleanup` L843; runner L1055–1076.
`tests/proof.test.mjs`: imports L26–33 and L50; `fakePartialInstallPlans` L562; L800; tests at L1755, L1783, L1843, L1875; D11 tests at L2023 and L2095; `runPartialInstall` at L2292; T01 at L2469; T02 at L2655.
`artifact-history.mjs`, artifacts, install, upgrade and readiness stay unchanged.
