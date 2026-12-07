# GRAF-D01-02 | tasks
Base `e4ff5f7c2353d3dc6c59ec361ba4c104a04e055c`; independent root; proposed not commissioned. T01 exact files, T02 tests consumes exact paths, parent T03 focused proof. Tests can be authored against frozen manifest concurrently only on disjoint worktree/files; execution after T01.

## T01 | CODE / PATCH | Promote exact native asset bytes
Read accepted [specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/8c8a79de157816c132053db1fb908073cb5a76cf/work/designs/open/grafana-observability/specimens/d1/README.md#decisions-and-open-gates), image lock and old artifact loader `infra/platform/observability/artifacts.mjs` (do not edit). Copy exact files from the accepted SHA using `git show 8c8a79de157816c132053db1fb908073cb5a76cf:<source-path>` into explicit new paths (create needed directories, refuse existing conflicting files). No modification of pinned YAML/query/dashboard semantics:

| Relative to `work/designs/open/grafana-observability/specimens/d1/` at accepted SHA | Destination | Exact blob |
| --- | --- | --- |
| compose.observability.yaml | compose.observability.yaml | f9820f9e9994748a4bca8704798820c337889a38 |
| collector.yaml | infra/platform/observability/dev/collector.yaml | 61232b18025592eab86aff26ddd99fb217fd6c21 |
| prometheus.yaml | infra/platform/observability/dev/prometheus.yaml | 5dc91642a8bf352a0315cd87cc1e06d6c4e17b4b |
| loki.yaml | infra/platform/observability/dev/loki.yaml | da72b03221cca7dd4e81c4ac94e63d3e0e51569c |
| tempo.yaml | infra/platform/observability/dev/tempo.yaml | f00ce90ddf7d5a5bf2a6115b39f2d7dc30accdf7 |
| provisioning/datasources.yaml | infra/platform/observability/dev/provisioning/datasources.yaml | b5c13642841f6fac0b599bb3a1877fbd50a38832 |
| provisioning/dashboards.yaml | infra/platform/observability/dev/provisioning/dashboards.yaml | 49bcc63911da05571e8c5b47cf3bd2e569a88073 |
| dashboards/overview.json | infra/platform/observability/dashboards/shared/overview.json | cafdf4aecaedbd3fbd7de4d027d7ea0f4a5fe9b9 |
| dashboards/runtime.json | infra/platform/observability/dashboards/shared/runtime.json | 4fa8774d925155258b27a11ea2ae25989c226d76 |
| dashboards/telemetry.json | infra/platform/observability/dashboards/shared/telemetry.json | d3cc41f03f3d22e35c68c4027aed544d161112d3 |
| promql-tests.json | infra/platform/observability/tests/fixtures/d1/promql-tests.json | 6bc97e03cfd0333ad56fc9001ae96fbf6b1d1f5c |

Confirm exact blob hashes (git hash-object) and existing lock digest matches. Do not derive from earlier local S9b file. H03 new `group_add`/mount/password_file MUST be the corrected versions, no secret contents. Preserve all old release/Kubernetes assets, no runtime autoactivation or root script. At coherent 02 source join design custodian removes redundant active specimen files and updates only live specimen navigation; original bytes remain at immutable accepted SHA. 03 consumes actual new files.

## T02 | TEST / PATCH | Native asset and two-project render checks
- Write new `infra/platform/observability/tests/d1-dev-assets.test.mjs` only. Read actual new files, existing `infra/platform/observability/tests/render.test.mjs` native/YAML patterns, `infra/development/compose.test.mjs` throwaway render conventions. Use Node built-ins + existing `yaml` parser, no new dependency or generic generator. Fixture scratch root mode0700; copy the ten actual files and create dummy cert/password/admin/ports paths only (no real checkout secret); use synthetic two project names/ports and nonzero UID/GID; use explicit selected Compose file/project-directory/env-file, `config --format json`, no daemon/mutation. Verify exact five pinned digests, no container_name/restart/privilege/docker socket, two IPv4 loopback ports only, one project-local network and four distinct project-local volume names/targets, all binds paired readonly/create_host_path:false, exactly two metrics-password binds/group adds, Collector sole server key and native user, no CA/client key, expected credential scopes, native admin/login and authenticated Grafana job/redirect false. Compare rendered inventories for two projects; no unintended project or backend exposure. Reject if rendered interpolation/port/config mismatch; fixture values only in test process, no actual secret render. Dashboard provider/UID/8 panels, stable datasource references, no nonexistent links, actual selectors, no D1 trace/RED placeholders. Assert exact pins/source contract, fixture tests are not pinned runtime.
- Native promtool uses copied dummy password file (corrected Prometheus config now references it), exact nine assertions. No default automatic image pulls or Docker service startup in source tests. Use actual native CLI in bounded owner proof below. If a checked asset contradiction is material stop; never edit accepted YAML for convenience.

## T03 | VERIFY | Source/config gate
Parent: `node --test infra/platform/observability/tests/d1-dev-assets.test.mjs` (explicit Compose binary, no daemon). Check `git hash-object` of T01 exact destinations. Native pin validation in [PROOF](PROOF.md) by acceptance lead only on available local images; no implicit pull. If unavailable mark NOT RUN and retain 04; independent reviewer decides indispensable check at checkpoint, no operational exposure. Correct changed Prom config cannot inherit S9c PASS. Source-only 02 cannot enable group via launcher. No existing cluster artifact changes.
