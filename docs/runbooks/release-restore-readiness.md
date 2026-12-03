# Release and restore readiness

**NOT TESTED.** Requirements for a future owner-authorized restore, not a production procedure. No backup inventory, restore, RPO or RTO is established here. Ordinary release application activation remains blocked after the reset. Do not use this checklist to resume a legacy story or deploy an unqualified application.

## Checklist

- Identify exact environment, owned target, source/format versions and approved recovery point. Quiesce affected writers under exclusive operational custody; no implicit peer stop.
- Inventory application PostgreSQL and migration ledger, applicable Temporal history/stores, exact immutable object revisions/roots and recoverable secret projections. Keep credentials private. Record dependencies, versions and retention; a backup of one store is not a coherent recovery.
- Restore into separately authorized isolated resources first. Check schema/version compatibility, actual effective roles, ledger and data integrity, authorized exact object readability, and applicable workflow history/replay. Health readiness alone proves none of those.
- Reconcile durable command receipts, dispatch/settlement/uncertain financial liabilities and execution identities before any resumed effect. Missing history or objects quarantines the affected scope. Do not reissue a paid call, erase unresolved liability, or reinterpret a restored grant as new authority.
- Prove appropriate application behavior, isolation, recovery and negative cases against the restored state before requesting owner permission to resume. Record exact observed data boundaries and timings; measure RPO/RTO rather than inventing them. Do not infer HA or backup validity from a Pod replacement, source tests or an intact volume.

No broad reset, automatic down migration, old credential fallback, blind retry, secret rotation, destructive cleanup or provider call is authorized by this page. Stop on unknown outcomes or failed identity/consistency checks. Use [uncertain work](uncertain-work-recovery.md), [database operations](../technical/platform/database-operations.md), [database infrastructure](../technical/platform/database-infrastructure.md), [deployment compatibility](../technical/platform/deployment-and-compatibility.md) and the appropriate component owner. A concrete restore/runbook must be selected and proved before actual execution.

Previous version: [revision-bound historical record](https://github.com/DenisSkulovic/offscreen-rpg/blob/37b5ca5c62a58a7f2e53dd61590ba792b4a8b1ea/docs/runbooks/release-restore-readiness.md).
