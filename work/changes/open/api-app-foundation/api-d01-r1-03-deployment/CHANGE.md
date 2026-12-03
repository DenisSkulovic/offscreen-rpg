# API-D01-R1-03 | Align ordinary API image and deployment

**Status: PROPOSED — pre-ratification planning record, NOT an implementation packet, Ready or commissioned.**  
**Repository:** `DenisSkulovic/offscreen-rpg` · **Source evidence:** `3cd49f2709648de54cf5f08e2f424d910be7080b` · **Proposed target:** `implementation/api-app-foundation` (not created).  
**Authority:** [API-D01 candidate](../../../../designs/open/api-app-foundation/README.md), [group register](../README.md); final reconciliation, independent design defense and owner ratification pending.  
**Prerequisites:** R1 accepted; R1-01 runtime and R1-02 supervisor postconditions required for combined proof; coordinate infrastructure and all co-writing designers.

The named scope below is for owner/committee reconciliation. File/symbol anchors are inspected evidence or explicitly proposed additions, not authorization to edit. After the design gate, finalize task cards, source map, proof fixtures and readiness for this precise scope; no implementation agent is assigned investigation or architecture choices.

## Intended delta

Only ordinary `game-api`, not retired synthetic `api-foundation`. One shared-file construction scope to avoid fragmented incompatible deployment. Existing role-specific values, security contexts, release image closure and migration Job retained. Do not alter Web/Worker/GA roles, live deployments, shared DB resources or migration SQL. If infra ownership requires another named Change, transfer this exact scope instead of duplicate edit.

| Source anchor | Proposed scope component |
| --- | --- |
| `infra/images/release/Dockerfile.services` API stage (`85b8eff6…`), `release-process-env-shim.mjs` (`ab9d3ee7…`) | Remove API-only historical env preload; direct nonroot Node PID1 compiled main. Retain standard env incl NODE_ENV and new API/DB options. No shim file deletion while other consumers exist. Preserve image workspace closure and migration CLI, build secret exclusion. |
| `infra/workloads/chart/templates/_helpers.tpl` `offscreen-app.doc.deployment.game-api.release` at baseline 448+, `offscreen-app.doc.deployment.game-api.dev` at 763+, `offscreen-app.dev.env.api` at 724+ (`dab5dabd…`) | Role-specific probes and grace; remove obsolete API `GAME_AUTHORITY_MODE/ORIGIN/SERVICE_TOKEN`, S3 block, `OFFSCREEN_DEFAULT_RULE_ROOT_HASH`. Retain active auth config/secret and slot/cookie isolation. Do not modify shared S3 helper or migration Job/other roles. |
| `infra/workloads/{chart/values.yaml,chart/values.schema.json,profiles/development.yaml,profiles/release.yaml}` | Role-specific existing values/validation; avoid changing global probe defaults used by other roles. Render startup 5s period/2s timeout/24 failures, live 10/2/3, ready 10/6/1, success 1. Release grace 30s, dev 45s; no preStop; no change to default replica counts/memory. |
| `apps/api/src/config/env.schema.ts`, `test/legacy-document-modes.test.mjs` | Retire obsolete env refusal/test only after actual producers incl image, dev/fixtures and external configuration are cleaned/censused; keep if any material producer remains. |
| `infra/workloads/tests/{render,workload-chart,api-foundation,d08-fixture}.test.mjs` and existing captured fixtures; `infra/images/release/test/{dockerfile-guard,image-closure,pod-bind-smoke}.test.mjs` | Update exact affected assertions; ordinary API probe proof separate from synthetic retired deployment. Do not regenerate unaffected role baselines or resurrect removed `dist/src/foundation/main.js`. Split API sibling-network test from retired GA coupling with infra owner. Native Docker test is not offline. |

## Proof boundary and holds

`pnpm workload:check`, focused `node --test infra/images/release/test/dockerfile-guard.test.mjs` and existing image closure checks, actual Helm dev/release render and diff: exact env/health/grace/API target; unrelated roles unchanged; source shell/CLI invocation and migration Job command `node packages/foundation/db/dist/src/migrations/cli.js` remain valid. API image must retain migration CLI while Job uses it. No Docker/Kubernetes test without owned disposable authority; joint R1 native release-shaped proof after source, actual nonroot image, sibling Service connectivity, two replicas and budget (pool max 5 each plus rollout/other users), DB outage/recovery without restart, SIGTERM and supervised dev reload. Record measured actual resources, not fake capacity claim.

Planner to close exact image/transitive env-reader and renderer/fixture census on reconciled baseline, command/role validation and API-only shim removal safety. Legacy synthetic binding and GA removal owned by infra, not this Change; report inherited obsolete tests and affected proof rather than blanket deleting. Current migration Job/schema ownership is external; if demolished/replaced by owner, reconcile exact new contract, no bypass. Explicit shared-file ownership, current active manifests and proof resources need refresh before readiness. All proof NOT RUN.
