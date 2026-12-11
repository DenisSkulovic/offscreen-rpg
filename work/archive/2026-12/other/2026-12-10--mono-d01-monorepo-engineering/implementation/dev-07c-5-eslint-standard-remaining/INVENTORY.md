# ESLint standard inventory

Command: `pnpm exec eslint . -f json` (repository root)
Main join tree after DEV-07C-4 batch 7 build
Totals: **84** errors, **5** warnings, **0** fatals

## (unused-eslint-disable)

ESLint `reportUnusedDisableDirectives` warnings (`ruleId` null). **0** error(s), **5** warning(s)

### Workspace: `apps/api`

| Path                                                        | Line | Sev     | Excerpt                                                                                                              |
| ----------------------------------------------------------- | ---: | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/modules/dev-stories/dev-events.controller.ts` |  139 | warning | `      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- prior SSE handler contract`           |
| `apps/api/src/modules/dev-stories/dev-events.controller.ts` |  142 | warning | `        ? // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- pattern match implies defined id` |
| `apps/api/src/modules/story-play/events.controller.ts`      |  124 | warning | `    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- prior SSE handler contract`             |

### Workspace: `infra/verification`

| Path                                        | Line | Sev     | Excerpt                                                  |
| ------------------------------------------- | ---: | ------- | -------------------------------------------------------- |
| `infra/verification/chaos/bounded-load.mjs` |  235 | warning | `      // eslint-disable-next-line no-await-in-loop`     |
| `infra/verification/chaos/bounded-load.mjs` |  249 | warning | `          // eslint-disable-next-line no-await-in-loop` |

## @typescript-eslint/consistent-type-imports

**5** error(s), **0** warning(s)

### Workspace: `apps/api`

| Path                                             | Line | Sev   | Excerpt                                                                |
| ------------------------------------------------ | ---: | ----- | ---------------------------------------------------------------------- |
| `apps/api/src/bootstrap/database-lifecycle.ts`   |    5 | error | `import { AuthOperations } from '../modules/auth/auth-operations.js';` |
| `apps/api/src/health/health.controller.ts`       |    2 | error | `import {`                                                             |
| `apps/api/src/health/health.controller.ts`       |    9 | error | `import { AuthOperations } from '../modules/auth/auth-operations.js';` |
| `apps/api/src/modules/admin/admin.controller.ts` |   24 | error | `import { AuthOperations } from '../auth/auth-operations.js';`         |
| `apps/api/src/modules/auth/auth.guard.ts`        |   12 | error | `import { AuthOperations } from './auth-operations.js';`               |

## @typescript-eslint/no-require-imports

**6** error(s), **0** warning(s)

### Workspace: `(repository root)`

| Path                                        | Line | Sev   | Excerpt                                                                      |
| ------------------------------------------- | ---: | ----- | ---------------------------------------------------------------------------- |
| `.cursor/hooks/model-budget-guard.test.cjs` |    2 | error | `const assert = require("node:assert/strict");`                              |
| `.cursor/hooks/model-budget-guard.test.cjs` |    3 | error | `const test = require("node:test");`                                         |
| `.cursor/hooks/model-budget-guard.test.cjs` |    4 | error | `const { evaluate, verdictForModel } = require("./model-budget-guard.cjs");` |

### Workspace: `work/designs/open`

| Path                                                           | Line | Sev   | Excerpt                                          |
| -------------------------------------------------------------- | ---: | ----- | ------------------------------------------------ |
| `work/designs/open/workspace/specimens/file-tree-contract.cjs` |    3 | error | `const assert = require('node:assert/strict');`  |
| `work/designs/open/workspace/specimens/working-files.cjs`      |    3 | error | `const assert = require('node:assert/strict');`  |
| `work/designs/open/workspace/specimens/working-files.cjs`      |    4 | error | `const { createHash } = require('node:crypto');` |

## @typescript-eslint/no-unused-vars

**51** error(s), **0** warning(s)

### Workspace: `apps/worker`

| Path                              | Line | Sev   | Excerpt                                                  |
| --------------------------------- | ---: | ----- | -------------------------------------------------------- |
| `apps/worker/test/start.test.mjs` |  106 | error | `  const { OFFSCREEN_DEPLOYMENT: _, ...unset } = valid;` |
| `apps/worker/test/start.test.mjs` |  155 | error | `    const { [name]: _, ...env } = valid;`               |
| `apps/worker/test/start.test.mjs` |  158 | error | `  const { MODELS_SCRIPT_MODULE: _, ...live } = valid;`  |

### Workspace: `infra/development`

| Path                                  | Line | Sev   | Excerpt                                                          |
| ------------------------------------- | ---: | ----- | ---------------------------------------------------------------- |
| `infra/development/launcher.test.mjs` | 1622 | error | `const TEMPORAL_FILE = () => join(tree, '.env.temporal.ports');` |

### Workspace: `infra/environments`

| Path                                        | Line | Sev   | Excerpt                                    |
| ------------------------------------------- | ---: | ----- | ------------------------------------------ |
| `infra/environments/infra-cli.mjs`          |  369 | error | `function deploymentIsReady(deployment) {` |
| `infra/environments/infra-presentation.mjs` |   55 | error | `function allowlistedPhase(phaseId) {`     |

### Workspace: `infra/platform`

| Path                                                                  | Line | Sev   | Excerpt                                                                                                   |
| --------------------------------------------------------------------- | ---: | ----- | --------------------------------------------------------------------------------------------------------- |
| `infra/platform/object-storage/providers/seaweedfs/observe.mjs`       |  221 | error | `function listSecretNames({ profileId, contextName, namespace, run }) {`                                  |
| `infra/platform/object-storage/providers/seaweedfs/provision.mjs`     |   66 | error | `function normalizeStringArray(value, fieldName) {`                                                       |
| `infra/platform/object-storage/providers/seaweedfs/provision.mjs`     |  452 | error | `  } catch (error) {`                                                                                     |
| `infra/platform/object-storage/tests/object-storage-install.test.mjs` |  375 | error | `    nativeCompatible = false,`                                                                           |
| `infra/platform/observability/readiness.mjs`                          |  171 | error | `function inventoryRowKey(row) {`                                                                         |
| `infra/platform/observability/readiness.mjs`                          |  754 | error | `function verifyHelmRevisions(helmReleases) {`                                                            |
| `infra/platform/observability/tests/install.test.mjs`                 | 1425 | error | `  const { artifactId: _a, historyId: _h, structuralReady: _s, desiredConverged: _d, ...legacy } = good;` |
| `infra/platform/observability/tests/install.test.mjs`                 | 1425 | error | `  const { artifactId: _a, historyId: _h, structuralReady: _s, desiredConverged: _d, ...legacy } = good;` |
| `infra/platform/observability/tests/install.test.mjs`                 | 1425 | error | `  const { artifactId: _a, historyId: _h, structuralReady: _s, desiredConverged: _d, ...legacy } = good;` |
| `infra/platform/observability/tests/install.test.mjs`                 | 1425 | error | `  const { artifactId: _a, historyId: _h, structuralReady: _s, desiredConverged: _d, ...legacy } = good;` |
| `infra/platform/observability/tests/install.test.mjs`                 | 1428 | error | `    'partial group': (() => { const { desiredConverged: _x, ...rest } = good; return rest; })(),`        |
| `infra/platform/postgres/config.mjs`                                  |   37 | error | `export function baselineCnpgClusterName(_env) {`                                                         |
| `infra/platform/postgres/tests/release-install.test.mjs`              |   79 | error | `function healthyClusterJson(instances) {`                                                                |
| `infra/platform/postgres/tests/topology.test.mjs`                     |  824 | error | `  const run = (command, args, options) => {`                                                             |
| `infra/platform/rabbitmq/tests/render.test.mjs`                       |   47 | error | `function expectedOwnerLabels(_profile) {`                                                                |
| `infra/platform/redis/config.mjs`                                     |   83 | error | `function profileValuesFileName(_profileId) {`                                                            |
| `infra/platform/redis/install.mjs`                                    |   90 | error | `function profileValuesFileName(_profileId) {`                                                            |
| `infra/platform/redis/install.mjs`                                    |  245 | error | `function proofNonceLabelKey(_profileId) {`                                                               |
| `infra/platform/redis/smoke-proof.mjs`                                |  241 | error | `export function proofNonceLabelKey(_profileId) {`                                                        |
| `infra/platform/redis/tests/inventory.test.mjs`                       |   15 | error | `const RESERVED_SERVICE = 'redis';`                                                                       |
| `infra/platform/temporal/tests/install.test.mjs`                      |   16 | error | `  const run = (command, args, options = {}) => {`                                                        |

### Workspace: `infra/verification`

| Path                                                                          | Line | Sev   | Excerpt                                                                 |
| ----------------------------------------------------------------------------- | ---: | ----- | ----------------------------------------------------------------------- |
| `infra/verification/chaos/test/fixture-adapter.mjs`                           |    6 | error | `export function unitScriptedOpeningResult(_task) {`                    |
| `infra/verification/chaos/test/scripted-driver.test.mjs`                      |  100 | error | `      applyCommittedPassage: ({ frozen: fr, optionId: picked }) => ({` |
| `infra/verification/release-acceptance/release-acceptance-preflight.test.mjs` |   87 | error | `  const spawnSync = (cmd, args, _options) => {`                        |

### Workspace: `packages/ai/models`

| Path                                                                | Line | Sev   | Excerpt                                                     |
| ------------------------------------------------------------------- | ---: | ----- | ----------------------------------------------------------- |
| `packages/ai/models/src/execution/stream-guard.ts`                  |  193 | error | `      const { delta: _delta, ...rest } = part;`            |
| `packages/ai/models/test/integration/agent-turn-durable.test.ts`    | 1232 | error | `const waitUntil = async (`                                 |
| `packages/ai/models/test/integration/openrouter-generation.test.ts` |   39 | error | `  body = okBody(),`                                        |
| `packages/ai/models/test/integration/openrouter-generation.test.ts` |   40 | error | `  status = 200,`                                           |
| `packages/ai/models/test/unit/transport.test.mjs`                   |   20 | error | `const bytesOf = (text) => new TextEncoder().encode(text);` |

### Workspace: `packages/commerce/usage`

| Path                                                              | Line | Sev   | Excerpt               |
| ----------------------------------------------------------------- | ---: | ----- | --------------------- |
| `packages/commerce/usage/test/integration/custody.integration.ts` | 1422 | error | `      _why: string,` |

### Workspace: `packages/domain/content-packages`

| Path                                                          | Line | Sev   | Excerpt                                                                             |
| ------------------------------------------------------------- | ---: | ----- | ----------------------------------------------------------------------------------- |
| `packages/domain/content-packages/test/source-files.test.mjs` |   60 | error | `test('readSourceFile reads nested regular files with exact bytes', async (t) => {` |

### Workspace: `packages/domain/story-play`

| Path                                                                   | Line | Sev   | Excerpt                                                                          |
| ---------------------------------------------------------------------- | ---: | ----- | -------------------------------------------------------------------------------- |
| `packages/domain/story-play/src/execution/local-live-funding.ts`       |   23 | error | `const missionKind = z.enum(['diagnostic', 'begin', 'continuation']);`           |
| `packages/domain/story-play/src/writing/route-policy.ts`               |  214 | error | `  const { capMicrousd: _caps, transport: _transport, ...selected } = route;`    |
| `packages/domain/story-play/src/writing/route-policy.ts`               |  214 | error | `  const { capMicrousd: _caps, transport: _transport, ...selected } = route;`    |
| `packages/domain/story-play/src/writing/steps/settle.ts`               |  337 | error | `      async (_tx, step, _erasurePending, _financialDisposition) => step,`       |
| `packages/domain/story-play/src/writing/steps/settle.ts`               |  337 | error | `      async (_tx, step, _erasurePending, _financialDisposition) => step,`       |
| `packages/domain/story-play/test/integration/live-finality-helpers.ts` |  206 | error | `  stepSuffix: string,`                                                          |
| `packages/domain/story-play/test/unit/usage-binding.test.ts`           |  309 | error | `  const { maxInputTokensPerStep: _omit, ...withoutInputCeiling } = LIVE_ROUTE;` |

### Workspace: `tools/verification`

| Path                                          | Line | Sev   | Excerpt   |
| --------------------------------------------- | ---: | ----- | --------- |
| `tools/verification/suites/infra/adapter.mjs` |  113 | error | `  live,` |

### Workspace: `work/designs/committee`

| Path                                                                                             | Line | Sev   | Excerpt                                                                                                                    |
| ------------------------------------------------------------------------------------------------ | ---: | ----- | -------------------------------------------------------------------------------------------------------------------------- |
| `work/designs/committee/domain-wave-v/walkthroughs/specimens/mastra-reuse/specimen-extended.mjs` |  127 | error | `  async readdir(p, opts = {}) {`                                                                                          |
| `work/designs/committee/domain-wave-v/walkthroughs/specimens/mastra-reuse/specimen-extended.mjs` |  209 | error | `  const activity = await attempt('x4-page-activity', async () => (await knowledge.getStorage()).listPageActivity?.({ pag` |

### Workspace: `work/designs/open`

| Path                                                             | Line | Sev   | Excerpt                                                      |
| ---------------------------------------------------------------- | ---: | ----- | ------------------------------------------------------------ |
| `work/designs/open/library/specimens/storage-lab/gen.mjs`        |   18 | error | `const pick = (arr) => arr[Math.floor(rnd() * arr.length)];` |
| `work/designs/open/library/specimens/storage-lab/strategies.mjs` |    4 | error | `import { readFileSync, readdirSync } from 'node:fs';`       |
| `work/designs/open/library/specimens/storage-lab/strategies.mjs` |    6 | error | `import { createHash, randomUUID } from 'node:crypto';`      |
| `work/designs/open/library/specimens/storage-lab/strategies.mjs` |  106 | error | `function chain(maxChain) {`                                 |

## no-control-regex

**5** error(s), **0** warning(s)

### Workspace: `infra/environments`

| Path                                             | Line | Sev   | Excerpt                                               |
| ------------------------------------------------ | ---: | ----- | ----------------------------------------------------- |
| `infra/environments/infra-presentation.test.mjs` |   11 | error | `  assert.equal(/\x1b\[[0-9;]*m/.test(text), false);` |

### Workspace: `infra/platform`

| Path                                                           | Line | Sev   | Excerpt                                               |
| -------------------------------------------------------------- | ---: | ----- | ----------------------------------------------------- |
| `infra/platform/postgres/tests/topology-presentation.test.mjs` |   13 | error | `  assert.equal(/\x1b\[[0-9;]*m/.test(text), false);` |

### Workspace: `infra/verification`

| Path                                                         | Line | Sev   | Excerpt                                                                |
| ------------------------------------------------------------ | ---: | ----- | ---------------------------------------------------------------------- |
| `infra/verification/diagnostic-engine.mjs`                   |   10 | error | `  return String(value ?? '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')` |
| `infra/verification/diagnostic-engine.mjs`                   |   11 | error | `    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')`                        |
| `infra/verification/release-acceptance/turn03/live-http.mjs` |  141 | error | `  return cookie.length > 0 && !/[\u0000-\u001F\u007F]/.test(cookie);` |

## no-empty

**2** error(s), **0** warning(s)

### Workspace: `infra/verification`

| Path                                       | Line | Sev   | Excerpt                                                                                                                      |
| ------------------------------------------ | ---: | ----- | ---------------------------------------------------------------------------------------------------------------------------- |
| `infra/verification/resource-snapshot.mjs` |   35 | error | `  try { meminfo=Object.fromEntries(readFileSync('/proc/meminfo','utf8').split('\n').filter(l=>/^(MemTotal\|MemAvailable\|S` |
| `infra/verification/resource-snapshot.mjs` |   36 | error | ` try { pressure=Object.fromEntries(['cpu','memory','io'].map(k=>[k,readFileSync('/proc/pressure/'+k,'utf8').trim()]));`     |

## no-redeclare

**3** error(s), **0** warning(s)

### Workspace: `apps/api`

| Path                                   | Line | Sev   | Excerpt                                           |
| -------------------------------------- | ---: | ----- | ------------------------------------------------- |
| `apps/api/test/request-route.test.mjs` |    4 | error | `/* global fetch, AbortController, setTimeout */` |
| `apps/api/test/request-route.test.mjs` |    4 | error | `/* global fetch, AbortController, setTimeout */` |
| `apps/api/test/request-route.test.mjs` |    4 | error | `/* global fetch, AbortController, setTimeout */` |

## no-useless-assignment

**7** error(s), **0** warning(s)

### Workspace: `infra/clusters`

| Path                                        | Line | Sev   | Excerpt                   |
| ------------------------------------------- | ---: | ----- | ------------------------- |
| `infra/clusters/kind/manager/lifecycle.mjs` |   48 | error | `  let createOk = false;` |

### Workspace: `infra/images`

| Path                                      | Line | Sev   | Excerpt                 |
| ----------------------------------------- | ---: | ----- | ----------------------- |
| `infra/images/common/workspace-graph.mjs` |   99 | error | `    let entries = [];` |

### Workspace: `infra/platform`

| Path                                                                   | Line | Sev   | Excerpt                      |
| ---------------------------------------------------------------------- | ---: | ----- | ---------------------------- |
| `infra/platform/object-storage/providers/seaweedfs/mutation-guard.mjs` |  612 | error | `  let operationOk = false;` |
| `infra/platform/observability/install.mjs`                             |  491 | error | `  let artifactSet = null;`  |
| `infra/platform/observability/tests/snapshot-fixtures.mjs`             |  291 | error | `    let podOwner = null;`   |

### Workspace: `infra/verification`

| Path                                                   | Line | Sev   | Excerpt                           |
| ------------------------------------------------------ | ---: | ----- | --------------------------------- |
| `infra/verification/release-acceptance/turn03/run.mjs` |  170 | error | `  let forkProofPresent = false;` |

### Workspace: `scripts/repo-tools`

| Path                                     | Line | Sev   | Excerpt                  |
| ---------------------------------------- | ---: | ----- | ------------------------ |
| `scripts/repo-tools/stack-preflight.mjs` |   57 | error | `  let observed = null;` |

## preserve-caught-error

**5** error(s), **0** warning(s)

### Workspace: `apps/api`

| Path                                      | Line | Sev   | Excerpt                                          |
| ----------------------------------------- | ---: | ----- | ------------------------------------------------ |
| `apps/api/src/bootstrap/story-runtime.ts` |   48 | error | `    throw new Error((error as Error).message);` |

### Workspace: `infra/development`

| Path                                  | Line | Sev   | Excerpt                                                                |
| ------------------------------------- | ---: | ----- | ---------------------------------------------------------------------- |
| `infra/development/host-identity.mjs` |  122 | error | `      throw new Error(`                                               |
| `infra/development/host-identity.mjs` |  125 | error | `    throw new Error('host identity directory could not be created');` |
| `infra/development/host-identity.mjs` |  328 | error | `      else throw new Error('host API readiness failed');`             |

### Workspace: `infra/platform`

| Path                                                                   | Line | Sev   | Excerpt                                                        |
| ---------------------------------------------------------------------- | ---: | ----- | -------------------------------------------------------------- |
| `infra/platform/object-storage/providers/seaweedfs/mutation-guard.mjs` |  603 | error | `      throw new Error('Object storage lock wait timed out');` |
