# Infrastructure verification

Runs the infrastructure source and diagnostic suites (`pnpm infra:verify`) and writes their reports. The scenarios it covers are listed in the [capability catalog](CAPABILITIES.md).

## Requirements

### Purpose

Give operators and agents a repeatable, truthful check of the infrastructure source and of the observable state of the clusters it inspects, without changing that environment.

### Required behavior

- **Truthful, independent results** as [verification](../../docs/system/engineering-environment.md#verification) requires: each check is reported on its own, independent checks continue after a failure, and an absent optional subject is NOT RUN, never PASS.
- **Diagnostics never act.** A diagnostic run starts, stops, repairs, deletes, provisions, migrates and spends nothing.
- **Optional observability row.** By default the release observability stack is an optional row: verified absence (no pending, `legacy` or foreign state) is NOT RUN, ready is PASS, and any partial, not-ready, `legacy`, foreign, pending, unreadable, timed-out, invalid or unsupported state is FAIL. When observability is explicitly selected, the row is required and verified absence is FAIL. Pending state is never mapped to absent or PASS. A missing or unreadable cluster is BLOCKED, never verified absence.
- **Aggregate status.** Any FAIL or BLOCKED makes the run fail; otherwise it succeeds.
- **Commands are safe to explore** and machine output is stable, as the [operator control](../../docs/system/observability-and-operability.md#operator-control) rule requires.
