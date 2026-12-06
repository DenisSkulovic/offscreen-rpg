# Legacy Kind platform | recovery reference

This page serves a workstation that still holds the former development or release Kind clusters. It is not a setup route. Host development is [development.md](development.md); dedicated Kind deployment testing is [deployment-testing.md](deployment-testing.md) and [infra/clusters/README.md](../../infra/clusters/README.md). Retained access grants no permission to mutate. Source dispatch for the facade is [offscreen.mjs](../../scripts/repo-tools/offscreen.mjs); a successful call is not qualification. Verify the checkout and target before any command.

## Recovery commands

- **Read-only:** `pnpm offscreen status`, `pnpm offscreen cluster list|status`, `pnpm offscreen platform status <env>`, `pnpm infra:status --env <env>`, `pnpm offscreen release status`, `pnpm stack:status`, `pnpm dev:legacy:status`, `pnpm infra:verify --suite source|diagnostic` ([catalog](../../infra/verification/CAPABILITIES.md)) and `pnpm infra:render <service> <dev|release> [section]`.
- **Owned stop, existing allowlists only:** `pnpm stack:down` and `pnpm dev:legacy:stop`. Neither deletes clusters, volumes, images or data.

The refused and exposed-but-unsupported commands are grouped in [infra/README.md](../../infra/README.md#recovery-only-navigation). Do not use them as ordinary operations.

**Stopped nodes.** If `pnpm offscreen status` reports STOPPED, the CLI will not start Docker nodes for you. After confirming no other session or job uses them, run `docker start <cluster>-control-plane <cluster>-worker` and `kubectl --context <context> wait --for=condition=Ready nodes --all --timeout=180s`. Stopping nodes is owner-only and manual, not a qualified suspension protocol: first stop owned applications (`pnpm dev:legacy:stop`), verify no other active sessions or jobs, quiesce stateful services by their own procedures ([PostgreSQL](kubernetes-postgres.md), [RabbitMQ](kubernetes-rabbitmq.md), [legacy slots](dev-worktree-stacks.md)), never scale everything down or delete volumes, and never stop an unknown or shared cluster. Scale a standalone Deployment only with a known intended replica count and exclusive ownership.

**Native inspection** (the CLI does not wrap these): `docker ps -a`, `kind get clusters`, `kubectl config get-contexts`, `kubectl --context <ctx> get nodes`, `get pods -A`, `get deploy,sts -A`, `get pvc -A`, `get events -A`, `logs`, `helm list -A --kube-context <ctx>`.

Linux/WSL is the current host assumption. On capacity failure stop only the attempted owned workload set, preserve tenants, report the blocker; do not delete another stack or lower gates. No production connection or paid-provider proof. Report the exact command, phase and next action rather than improvising kubectl writes.

## Platform CLI human output

`pnpm infra:status` prints one JSON object by default; explicit `--json` is equivalent. `--human` prints a plain multi-line summary on stdout. `--help` is static and makes zero host or cluster calls. `--no-color` is accepted only with `--human`. Mutually exclusive or repeated flags refuse before any runner. Human text allowlists service and phase ids and never prints raw child stderr, argv or environment; overall `ok` is not equated with every service healthy. Live readiness and operator acceptance remain NOT RUN. PostgreSQL topology output: [kubernetes-postgres](kubernetes-postgres.md).

## Workload chart

`infra/workloads/render.mjs`, the six-role profiles and `infra:render:workloads` are retired. The native chart is [infra/workloads/chart/](../../infra/workloads/chart/), checked by `pnpm workload:check`. The former profile and override text is at [the planning-base revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/local-development-platform.md).
