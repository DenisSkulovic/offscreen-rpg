// Help text for `pnpm offscreen`, one entry per command group.
export const HELP = {
  root: `Offscreen operator entry point (adapter over existing commands)

Usage: pnpm offscreen <command> [options]

  status                          Overview of local Kind clusters (read-only)
  cluster list|status             Inspect clusters (read-only)
  platform status <env>           Release platform services, human output
  release status|down             Release application lifecycle (recovery)
  postgres plan|ensure|status     PostgreSQL topology (existing options)
  verify --suite <suite>          Infrastructure verification

Run "pnpm offscreen <command> --help" for details. Native docker, kind, kubectl
and helm remain your inspection tools.
`,
  status: `Usage: pnpm offscreen status [--json]

Read-only overview of the release Kind cluster from Docker and Kind
inventory. Reports container state only, not Kubernetes readiness.
`,
  cluster: `Usage:
  pnpm offscreen cluster list [--json]
  pnpm offscreen cluster status [release] [--json]
`,
  platform: `Usage: pnpm offscreen platform status release [--services SELECTION] [--json]

SELECTION is core (default), none, all or a comma-separated service list. Human
output by default; --json prints the existing machine report. Omitted services are
not stopped.
`,
  release: `Usage: pnpm offscreen release <status|down> [--json]

status prints READY / NOT READY for cluster, service and playable separately
(--json prints the legacy report). down removes application resources, not
cluster nodes.
`,
  postgres: `Usage: pnpm offscreen postgres <plan|ensure|status> --env release [options]

Delegates to "pnpm infra:postgres"; run "pnpm infra:postgres --help" for options.
`,
  verify: `Usage: pnpm offscreen verify --suite <suite> [options]

Delegates to "pnpm infra:verify"; run "pnpm infra:verify" options as documented.
`,
};
