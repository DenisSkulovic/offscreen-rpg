# INFRA/DEV | Tracked caller census and disposition routing

**Evidence, not dispatch authority.** Owner supplied read-only local `infra-dev-census.txt`; SHA256 `6838d8b1e6d1ae8a7560270015c2b4b0fe9ce7fbdea80312a1f98f0f0e2447ea`. HEAD and origin/main `697123bc8b929fc9b7caa0bf92a8cf38bc79ce44` match verified remote main. This evidence contains matched tokens and line anchors, not full source or live state. 1,106 matches in 178 distinct main files. Counts include duplicates on a line and historical/fixture/negative references; not unique imports, required edits, or proof no other dynamic callers exist. No file contents/credentials/live resource observations supplied. The attached worktree list contains many old detached/frozen/implementation paths, not authority to delete or reactivate any.

| Ref | SHA | Matches / unique files |
| --- | --- | --- |
| main | `697123bc8b929fc9b7caa0bf92a8cf38bc79ce44` | 1106 / 178 |
| implementation/api-app-foundation | `44644ef11e8e4ecda4154037565a226527a8b008` | 1116 / 180 |
| implementation/web-app-foundation | `d4436540eb6aeb2f8143cbda543b4119dc033c91` | 1106 / 178 |
| implementation/database-runtime | `e2a2d43b651aa24fe22bc8631d76a8a45d8f9828` | 1087 / 170 |
| implementation/observability | `5894c341797a5fb7d311b9af44bf31005df25de6` | 1106 / 178 |

Actual main source and branch receipts re-read via GitHub. DB branch R5–R7 authorized custody inspection found inspected product probe runs complete, task queues empty, no paid records/locks or provider config key names; 12 stopped D6 SQL containers not inspected. [Receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/e2a2d43b651aa24fe22bc8631d76a8a45d8f9828/work/changes/archive/2026-12/db/2026-12-03--db-d01-r5-r7-retirement/CHANGE.md). On DB branch actual remaining `temporal-runtime` token matches outside Markdown: `apps/worker/package.json`, `apps/worker/src/roles/temporal-probe/index.ts`, `infra/images/common/workspace-graph.test.mjs`, `infra/images/development/sync-plan.test.mjs`, wrapper's own package/client/host, `packages/platform/storyteller-developer/src/http-mission.ts`. R3/R4 remain exact source closure; old probes completed is not blanket recovery closure. Historical source evidence `e2a2d43b` showed native DB runtime done but old migration CLI lacked expected database/role, and DB verification suite residual held. Superseding DB component receipt: Published DB component at [`2778288ec`](https://github.com/DenisSkulovic/offscreen-rpg/blob/2778288ec691b0f198d62e238bed3c529292fd5a/work/changes/archive/2026-12/db/2026-12-03--db-d01-fc-final/CHANGE.md): 12/12 real PostgreSQL integration tests PASS and 45/45 unit tests PASS (owner report; integration receipt independently read). Exact [CLI](https://github.com/DenisSkulovic/offscreen-rpg/blob/2778288ec691b0f198d62e238bed3c529292fd5a/packages/foundation/db/src/migrations/cli.ts) and [runner](https://github.com/DenisSkulovic/offscreen-rpg/blob/2778288ec691b0f198d62e238bed3c529292fd5a/packages/foundation/db/src/migrations/migrate.ts) inspected. Unknown-commit, environment and joint acceptance remain NOT RUN; DB target is not merged into main. Do not rebuild obsolete Tilt callers; R3/DEV-03 recovery holds unchanged. API source readiness controller still uses Terminus despite selected no-Terminus contract; API owner resolves, INFRA does not silently change health semantics. No independent review/activation claim.

## Path-level routing

Owner classification below is conservative. It identifies accountable scope and explicit holds, not an unconditional deletion list. Full source contents inspected for primary entrypoints/chart/image/SQL/CI anchors; remaining matched paths require exact affected source disposition on the final candidate. Only actual surviving executable dependency/recovery need holds relevant source deletion. No delegate receives broad investigate/design work. Prior inventories [INFRA](../../../../designs/archive/application-deployment/CONVERGENCE.md), [DEV](../../../../designs/archive/development-environments/INVENTORY.md), [DB CONSUMERS](../../../../designs/archive/database-foundation-renewal/CONSUMERS.md) remain provenance, not active legacy contracts.

| Main path | Matched line anchors (min–max) | Count | Accountable scope |
| --- | --- | ---: | --- |
| `Tiltfile` | 1–136 | 5 | DEV R3 active launch refusal; recovery paths held |
| `apps/api/package.json` | 26–26 | 1 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `apps/web/README.md` | 22–22 | 1 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `apps/web/src/server/proxy-admission.test.ts` | 19–19 | 1 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `apps/web/src/server/web-profile.test.ts` | 2–3 | 2 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `apps/worker/README.md` | 11–164 | 22 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `apps/worker/package.json` | 14–14 | 1 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/src/bootstrap.ts` | 173–173 | 1 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/src/config/env.schema.ts` | 45–104 | 3 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/src/main.ts` | 7–7 | 1 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/src/roles/temporal-probe/index.ts` | 2–62 | 3 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/test/config.test.mjs` | 130–169 | 8 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/test/integration/native-process.test.mjs` | 287–287 | 1 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/test/lifecycle.test.mjs` | 297–303 | 2 | WRK R3 app/test owner; coherent probe retirement |
| `apps/worker/test/temporal-probe.test.mjs` | 5–69 | 3 | WRK R3 app/test owner; coherent probe retirement |
| `eslint.config.mjs` | 84–455 | 5 | Shared policy owner; preserve actual boundary checks; not blanket delete |
| `infra/README.md` | 28–32 | 6 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `infra/environments/release/credentials.mjs` | 34–36 | 3 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/edge-probe.mjs` | 41–41 | 1 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/edge-transition.mjs` | 83–556 | 2 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/edge-transition.test.mjs` | 144–994 | 2 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/game-edge-route.yaml` | 34–34 | 1 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/install.sh` | 8–347 | 8 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/migration.mjs` | 654–654 | 1 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/owned-app-resources.json` | 14–15 | 2 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/rollout.mjs` | 30–817 | 7 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/test/credentials.test.mjs` | 17–703 | 15 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/test/migration.test.mjs` | 8–30 | 2 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/test/rollout.test.mjs` | 8–624 | 5 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/web-e1-artifact-qualification.mjs` | 40–371 | 11 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/environments/release/web-e1-artifact-qualification.test.mjs` | 117–209 | 7 | INFRA-04/DEV-03 old release orchestration; no mutation, recovery hold |
| `infra/images/common/workspace-graph.mjs` | 5–235 | 4 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/common/workspace-graph.test.mjs` | 13–121 | 6 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/development/sync-plan.mjs` | 8–251 | 6 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/development/sync-plan.test.mjs` | 30–149 | 7 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/development/tests/dev-slot-image-plan.test.mjs` | 260–586 | 3 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/development/tests/load-dev-slot-image.test.mjs` | 320–320 | 1 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/development/tests/packaging.test.mjs` | 38–56 | 2 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/distribution/der-agent-artifact.test.mjs` | 105–105 | 1 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/distribution/kind-image-loader.mjs` | 721–722 | 2 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/Dockerfile.services` | 48–60 | 3 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/FAST-PATH.md` | 16–34 | 2 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `infra/images/release/build-release-images.sh` | 79–84 | 3 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/build-worker.sh` | 6–6 | 1 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/build.sh` | 16–16 | 1 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/lib-build.sh` | 14–73 | 5 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/production-workspace-closure.test.mjs` | 22–164 | 5 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/select-affected-images.mjs` | 8–151 | 8 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/test/dockerfile-guard.test.mjs` | 36–153 | 5 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/test/image-closure.test.mjs` | 76–76 | 1 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/test/overlay-guard.test.mjs` | 10–400 | 8 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/test/pod-bind-smoke.test.mjs` | 205–246 | 3 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/images/release/test/warm-path.test.mjs` | 39–168 | 5 | INFRA-03 native artifact/R3 active producer closure; retain real recovery as needed |
| `infra/monitoring/kube.py` | 69–69 | 1 | INFRA old status/report recovery; held, no new monitor |
| `infra/platform/observability/forward.mjs` | 994–994 | 1 | OBS native activation/recovery owner; no speculative collector cutover |
| `infra/verification/CAPABILITIES.md` | 38–127 | 3 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `infra/verification/dev-environments/lifecycle-programme.mjs` | 19–317 | 2 | DEV-03 old activation/verification vs actual recovery test; held |
| `infra/verification/dev-environments/recovery-programme.mjs` | 313–390 | 2 | DEV-03 old activation/verification vs actual recovery test; held |
| `infra/verification/dev-environments/selective-profile-programme.mjs` | 33–441 | 6 | DEV-03 old activation/verification vs actual recovery test; held |
| `infra/verification/release-acceptance/release-acceptance-preflight.mjs` | 119–130 | 2 | INFRA verification owner; actual scope/proof and recovery held |
| `infra/verification/smoke/observability/resources.mjs` | 164–164 | 1 | OBS native activation/recovery owner; no speculative collector cutover |
| `infra/verification/smoke/observability/tests/proof.test.mjs` | 758–758 | 1 | OBS native activation/recovery owner; no speculative collector cutover |
| `infra/verification/smoke/temporal/qualify.mjs` | 268–531 | 2 | DB/TMP/AGT R1/R2 source receipts on DB branch; no duplicate retirement |
| `infra/verification/smoke/temporal/qualify.test.mjs` | 16–118 | 3 | DB/TMP/AGT R1/R2 source receipts on DB branch; no duplicate retirement |
| `infra/verification/source/tilt/dev-tiltfile-api-authority.test.mjs` | 6–91 | 8 | DEV-03 old activation/verification vs actual recovery test; held |
| `infra/verification/source/tilt/dev-tiltfile-web.test.mjs` | 6–109 | 2 | DEV-03 old activation/verification vs actual recovery test; held |
| `infra/verification/source/tilt/dev-tiltfile-workers.test.mjs` | 6–118 | 6 | DEV-03 old activation/verification vs actual recovery test; held |
| `infra/workloads/chart/templates/_helpers.tpl` | 311–1003 | 23 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/chart/templates/deployments.yaml` | 13–21 | 3 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/chart/templates/services.yaml` | 28–28 | 1 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/chart/templates/worker.yaml` | 16–133 | 8 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/chart/values.schema.json` | 23–23 | 1 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/chart/values.yaml` | 8–9 | 2 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/profiles/development.yaml` | 36–41 | 2 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/profiles/release.yaml` | 61–61 | 1 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/render.mjs` | 592–779 | 2 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/api-foundation.test.mjs` | 6–135 | 3 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/d08-fixture.test.mjs` | 3–230 | 6 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/fixtures/capture-baselines.mjs` | 9–9 | 1 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/fixtures/dev-1-baseline.json` | 140–377 | 9 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/fixtures/dev-2-baseline.json` | 140–377 | 9 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/fixtures/release-baseline.json` | 101–878 | 18 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/helpers/dev-bindings.mjs` | 4–4 | 1 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/render.test.mjs` | 16–561 | 30 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/worker-deployment.test.mjs` | 17–186 | 7 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `infra/workloads/tests/workload-chart.test.mjs` | 8–548 | 21 | INFRA-02 direct chart/DEV-03 R3; old test or recovery classification required |
| `package.json` | 12–76 | 8 | Serialized root manifest; DEV/INFRA cutover, DB owner changes preserved |
| `packages/README.md` | 3–89 | 11 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `packages/ai/agents/README.md` | 25–25 | 1 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `packages/ai/agents/package.json` | 34–34 | 1 | DB/TMP/AGT R1/R2 source receipts on DB branch; no duplicate retirement |
| `packages/ai/agents/verification/qualification.mjs` | 9–13 | 3 | DB/TMP/AGT R1/R2 source receipts on DB branch; no duplicate retirement |
| `packages/foundation/README.md` | 45–45 | 1 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `packages/foundation/document-versioning/verification/legacy/isolation-app-closure.test.mjs` | 17–71 | 4 | LIB/DB package proof owner; held disposition, no source deletion by INFRA |
| `packages/foundation/temporal-runtime/README.md` | 1–16 | 3 | Historical/current docs; owning technical contract reconciliation; not runtime proof |
| `packages/foundation/temporal-runtime/package.json` | 2–2 | 1 | TMP R4 wrapper only; wait actual R3 closure |
| `packages/foundation/temporal-runtime/src/client.ts` | 37–66 | 4 | TMP R4 wrapper only; wait actual R3 closure |
| `packages/foundation/temporal-runtime/src/host.ts` | 75–294 | 11 | TMP R4 wrapper only; wait actual R3 closure |
| `packages/platform/storyteller-developer/src/http-mission.ts` | 86–86 | 1 | TMP/Storyteller counterpart; preserve package; remove only actual obsolete wrapper reference |
| `packages/platform/storyteller-developer/test/client-primitives.test.mjs` | 13–13 | 1 | TMP/Storyteller counterpart; preserve package; remove only actual obsolete wrapper reference |
| `packages/platform/storyteller-developer/test/http-mission.test.mjs` | 15–15 | 1 | TMP/Storyteller counterpart; preserve package; remove only actual obsolete wrapper reference |
| `scripts/repo-tools/affected-check.test.mjs` | 80–108 | 3 | General repo or operator tooling; preserve unrelated function; targeted closure only |
| `scripts/repo-tools/archive-changes.test.mjs` | 31–31 | 1 | General repo or operator tooling; preserve unrelated function; targeted closure only |
| `scripts/repo-tools/check-dxk05-ci-guards.mjs` | 111–111 | 1 | CI/manifest/command checks; replace obsolete assumptions, preserve actual negatives |
| `scripts/repo-tools/check-dxk06-compose-remnants.mjs` | 10–50 | 4 | CI/manifest/command checks; replace obsolete assumptions, preserve actual negatives |
| `scripts/repo-tools/check-lab-manifests.mjs` | 22–329 | 5 | CI/manifest/command checks; replace obsolete assumptions, preserve actual negatives |
| `scripts/repo-tools/host-domain-imports.mjs` | 12–12 | 1 | General repo or operator tooling; preserve unrelated function; targeted closure only |
| `scripts/repo-tools/host-domain-imports.test.mjs` | 16–16 | 1 | General repo or operator tooling; preserve unrelated function; targeted closure only |
| `scripts/repo-tools/infra-layout.test.mjs` | 8–876 | 7 | CI/manifest/command checks; replace obsolete assumptions, preserve actual negatives |
| `scripts/repo-tools/module-graph.mjs` | 1021–1025 | 2 | General repo or operator tooling; preserve unrelated function; targeted closure only |
| `scripts/repo-tools/module-graph.test.mjs` | 765–930 | 14 | General repo or operator tooling; preserve unrelated function; targeted closure only |
| `scripts/repo-tools/offscreen.mjs` | 17–17 | 1 | INFRA/DEV active command closure; recovery-only hold |
| `scripts/repo-tools/repair-docker-desktop.ps1` | 69–69 | 1 | General repo or operator tooling; preserve unrelated function; targeted closure only |
| `scripts/repo-tools/root-command-surface.test.mjs` | 28–60 | 2 | CI/manifest/command checks; replace obsolete assumptions, preserve actual negatives |
| `scripts/repo-tools/stack-acceptance.mjs` | 138–138 | 1 | INFRA/DEV active command closure; recovery-only hold |
| `scripts/repo-tools/stack-acceptance.test.mjs` | 16–16 | 1 | INFRA/DEV active command closure; recovery-only hold |
| `scripts/repo-tools/stack-health.mjs` | 11–11 | 1 | INFRA/DEV active command closure; recovery-only hold |
| `scripts/repo-tools/stack-health.test.mjs` | 10–71 | 4 | INFRA/DEV active command closure; recovery-only hold |
| `scripts/repo-tools/stack-run.test.mjs` | 52–52 | 1 | INFRA/DEV active command closure; recovery-only hold |
| `scripts/repo-tools/testlab-funding.mjs` | 11–479 | 3 | Financial/testlab owner; preserve fail-closed, never remap authorization |
| `scripts/repo-tools/testlab-kind-cli.mjs` | 8–99 | 3 | Financial/testlab owner; preserve fail-closed, never remap authorization |
| `scripts/repo-tools/testlab-kind-observer.mjs` | 268–268 | 1 | Financial/testlab owner; preserve fail-closed, never remap authorization |
| `scripts/repo-tools/testlab-target-guard.mjs` | 26–415 | 5 | Financial/testlab owner; preserve fail-closed, never remap authorization |
| `scripts/repo-tools/testlab-target-guard.test.mjs` | 4–221 | 14 | Financial/testlab owner; preserve fail-closed, never remap authorization |
| `tools/api-integration/scripts/d08-native-io.mjs` | 50–121 | 2 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `tools/api-integration/scripts/d08-native-io.test.mjs` | 551–551 | 1 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `tools/api-integration/scripts/d08-native-owner.mjs` | 803–813 | 3 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `tools/api-integration/scripts/d08-native-owner.test.mjs` | 828–2411 | 4 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `tools/api-integration/test/bootstrap.test.ts` | 25–25 | 1 | API/WEB/AUTHN A1 owner; preserve exact operation/security tests |
| `tools/dev-environments/runtime/check-packaging.mjs` | 8–8 | 1 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/runtime/compile-watch.mjs` | 453–453 | 1 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/d08-ready.mjs` | 33–33 | 1 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/d08-zero-barrier.mjs` | 1514–1668 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-agent-observation.mjs` | 2–589 | 14 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-agent-park.mjs` | 2–12 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-agent-startup.mjs` | 2–617 | 33 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-agent-status.mjs` | 1–34 | 3 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-api-foundation-observation.mjs` | 36–38 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-api-foundation-startup.mjs` | 38–558 | 10 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-lifecycle.mjs` | 29–3957 | 13 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-slot-startup.mjs` | 23–1104 | 15 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/application/dev-status.mjs` | 27–630 | 3 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/cli/dev-tilt.mjs` | 13–14 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/domain/d08-fixture.mjs` | 16–16 | 1 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/domain/dev-agent-worker.mjs` | 76–243 | 38 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/domain/dev-environment-session.mjs` | 20–1246 | 13 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/domain/dev-slot-topology.mjs` | 9–13 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/domain/dev-worktree-registry.mjs` | 23–1301 | 11 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs` | 5–1298 | 44 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/src/rendering/dev-slot-project.mjs` | 11–21 | 4 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/d08-custody-fence.test.mjs` | 10–497 | 25 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/d08-fixture.test.mjs` | 28–338 | 4 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/d08-joint.test.mjs` | 19–1089 | 3 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/d08-lifecycle.test.mjs` | 4–15 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/d08-render.test.mjs` | 7–58 | 3 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-agent-capacity.test.mjs` | 102–291 | 7 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-agent-status-wiring.test.mjs` | 11–270 | 23 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-agent-worker.test.mjs` | 11–1008 | 95 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-api-foundation-admission.test.mjs` | 140–908 | 15 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-api-foundation-joint.test.mjs` | 31–385 | 10 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-api-foundation-lifecycle.test.mjs` | 5–378 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-api-foundation-record.test.mjs` | 857–863 | 3 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-compile-watch.test.mjs` | 23–23 | 1 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-cutover-preflight.test.mjs` | 12–13 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-environment-session.test.mjs` | 126–2245 | 19 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-fu03-startup.test.mjs` | 6–6 | 1 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-slot-app-graph.test.mjs` | 4–669 | 38 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-slot-operation-lock.test.mjs` | 182–231 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-slot-project.test.mjs` | 226–739 | 5 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-slot-startup.test.mjs` | 52–2397 | 23 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-three-app-topology.test.mjs` | 14–360 | 14 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-tilt.test.mjs` | 8–2101 | 14 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-tiltfile-split.test.mjs` | 8–101 | 5 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-toy-breaker-campaign.test.mjs` | 115–566 | 2 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-v2-cli-startup.test.mjs` | 24–627 | 15 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/dev-environments/test/dev-web-readiness.test.mjs` | 12–377 | 7 | DEV-03 legacy launch/fixture vs retained owned status/park; held exact closure |
| `tools/verification/package.json` | 11–11 | 1 | DB/TMP/AGT R1/R2 source receipts on DB branch; no duplicate retirement |
| `tools/verification/suites/packages/inference/native-cases.mjs` | 45–46 | 2 | DB/TMP/AGT R1/R2 source receipts on DB branch; no duplicate retirement |
| `tools/verification/suites/packages/inference/qualify.test.mjs` | 54–2724 | 6 | DB/TMP/AGT R1/R2 source receipts on DB branch; no duplicate retirement |

## Material gaps before dispatch / deletion

- CI guard paths not selected by original token grep: `scripts/repo-tools/check-dxk06-compose-remnants.mjs`, its test, `ci-change-scope.mjs` and test; source inspection established the first-wave Compose CI conflict. DEV-01 corrects it, including native config fixture.
- Actual aggregate R3 integration target and recovery-only source access need custodian evidence. Retain original checkout path identity, owned status/stop, actual session and resource records. Never remove by count, glob or assume no data because no current product importer.
- New API/Web/AuthN/DB/OBS composition and pinned migration/production packaging closure still need actual final source. Exact production API image path is planner-held in INFRA-03 T02; no speculative native deploy behavior, no coding agent architecture task.
- Local runtime proof, actual legacy registry/S3/Redis/OBS/stopped qualification custody, optional service disposition and native N→N+1/two-worktree tests not supplied or performed. No destructive authority.


## Disposition update (2026-12-04, constructed on main)

At `f2cb74638` the active entrypoints were disconnected: chart (INFRA-02), images (INFRA-03), host development and Tilt/stack launch retirement (DEV-02/03). **Retained recovery-only, awaiting owner disposition of the legacy estate:** `tools/dev-environments` (status/stop, registry, SQL-tenant helpers used by platform tooling) with the old renderer and chart relocated to `tools/dev-environments/legacy/workloads`; `infra/images/{development,distribution,common}`; `infra/environments/release/edge-route-lock.sh` and web-artifact fixtures; `infra/verification/{dev-environments,release-acceptance}`; `scripts/repo-tools/stack*.mjs` (status/down only). The deleted release controller, six-role chart, release Dockerfiles/build scripts and Tilt source tests are recoverable from Git history before this change. Pre-existing stale failures remain in the legacy suites and are not hidden: 90 in `tools/dev-environments`, plus the INF-MOVE-MAP atlas tests in `scripts/repo-tools/infra-layout.test.mjs` (missing `work/undertakings` path). Stale `infra/images` loader, closure, graph and command-surface fixtures were corrected to the current two-app reality.
