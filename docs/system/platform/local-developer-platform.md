# Release platform | capability contract

**Persistent workstation evidence:** [workstation observability](workstation-observability.md) owns resource history and measurement semantics independently of application lifecycle. INF44–47 source-only; no installed-monitor claim.

Owner direction 2026-11-24. Reviewed integration baseline `91bc2af40a94cdf9a95ee7db31a846d60f3abd0c` (INF36). Target design, NOT a claim that all capabilities are implemented. Current operational commands are in the [release platform runbook](../../runbooks/kubernetes/previous-release-cluster.md); repeatable acceptance belongs to [capability catalog](../../../infra/verification/CAPABILITIES.md). Daily development is not part of this page: it is host processes plus Docker Compose ([developer environments](developer-environments.md)).

**Operator presentation and inspection:** [infrastructure operator experience](infrastructure-operator-experience.md) defines shared CLI output, progress, diagnostics and migration standards; implementation is incremental.

**Owner-ratified target (2026-12-03):** [developer environments](developer-environments.md#ratified-dev-d01-e1-development-target-2026-12-03) and [deployment](deployment-and-compatibility.md#ratified-infra-d01-deployment-target-2026-12-03), candidate `65840316a57b62be671e83af1ce99b8863bfae2c`, select native Compose + host development and independent on-demand Kind deployment testing. The material below concerns the previous release estate. Retain recovery access and valid safety obligations until actual disposition; no implementation, operation or deletion permission follows.

## Goal and non-goals

An operator with limited DevOps knowledge or a cheap coding agent can run the release cluster, selected backing services, or a realistic multi-replica release experiment using a few predictable commands. Standard Kind, Helm and Kubernetes do the actual work. Reuse existing installers and chart. No second controller, scheduler, configuration language, daemon, Terraform, GitOps or enterprise hardening program.

## Composition axes

| Axis | Target choices | Owner |
| --- | --- | --- |
| Cluster | release; cluster-only | Kind manager, existing identity |
| Platform | none, core, explicit comma-separated services, all | platform-plan and service installers |
| Application | none or the release application | release installer |
| Resources | default, measured small preset, ordinary Helm values overrides | existing chart/profiles |
| Data | local retained, imported sanitized snapshot, isolated external staging test binding, production read-only diagnostic | explicit connection configuration and existing tenant authorities |
| Parallelism | release replicas by role | Kubernetes Deployments |

The cluster ID remains offscreen-release. The release environment is local production-style acceptance, not actual production. Platform ensure is additive: omission never deletes services. Stop preserves tenants. Destructive cluster or tenant operations remain separate. Do not introduce arbitrary cluster names or automatic data cleanup.

## Developer commands (target, not present yet)

The heading is a legacy anchor. It covers two kinds of command, kept apart below: source-present commands that already run, and target-only subcapabilities that no parser or installer accepts yet. Source presence means the entry point exists and parses at reviewed source; it is not live qualification, and the [release platform runbook](../../runbooks/kubernetes/previous-release-cluster.md) is the only current quick reference.

### Source-present

- `pnpm infra:status --env release --services none|core|all|postgres,redis` (`infra/environments/infra-cli.mjs`): read-only recovery status only. Generic `infra:plan` / `infra:up` is retired ([planning base](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/technical/platform/local-developer-platform.md)). Default stdout remains JSON; explicit `--human` selects plain presentation (INF56 source).
- `pnpm stack:status` and `pnpm stack:down`: recovery only on an existing release cluster (read-only status and owned allowlist down). `stack:up` and `stack:reset` are retired at the CLI.
- `pnpm infra:verify --suite source|diagnostic`: source and diagnostic are accepted; `smoke` and `full` are in `NOT_IMPLEMENTED_SUITES` of `infra/verification/verify.mjs` and are refused at the reviewed source.

### Target-only subcapabilities (not accepted by any current command)

- `pnpm infra:verify --suite smoke|full` as the unified repeatable entry. Source suite does no mutation. Live suites require explicit scoped authorization and availability; full means all selected catalog cases, and blocked cases report BLOCKED/NOT-RUN, never pass by omission. No production credentials or provider spend.

If a later owner has implemented a target above, return the exact source to the planner; do not read this page's target wording as current without that check.

Use normal Helm values files for resource/replica overrides; reserve chart identity, Secret references, selectors and bindings to actual owners. Target per-role replica override with existing scalar default, no autoscaler. Small preset measured on workstation; do not promise capacity or lower existing admission thresholds before measurement.

## External data and portability

Prefer a sanitized snapshot restored into a disposable local database for production-like experiments. An external staging database may be bound only through explicitly selected isolated test credentials/database and a compatible schema; local migration runner, tenant provisioning, background workers and writes must not automatically target arbitrary remote databases. Production direct connection is read-only diagnostic tooling, not normal application activation; application write paths/migrations/relay workers cannot use production credentials. External credentials local ignored files or existing Secret, not tracked values or logs. External S3/Temporal bindings later only if workflow isolation is explicit. No arbitrary network tunnel manager.

Current implementation is Linux/WSL-specific: /proc memory/process identity, kernel flock and shell tooling. Native macOS is a target, not supported today; before claiming it, provide native host adapters or explicitly supported Linux execution environment, confirm Docker/Kind ARM64 compatibility and run same capability catalog. Keep host compatibility thin; no general OS abstraction framework.

## Finish line

Permanent catalog remains beside infrastructure. Use case failures drive targeted fixes; no repeated hypothetical security audit. Source Done and historical runtime evidence do not substitute for live evidence at a current revision. Record startup timing, actual active roles and selected config.
