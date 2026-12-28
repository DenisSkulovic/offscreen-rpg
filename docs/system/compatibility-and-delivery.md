# Compatibility and delivery

**Type:** system requirements. **Owns:** how changes to stored schemas, durable execution and deployed artifacts reach an environment without breaking stored history, in-flight work or the other running version, and what the release environment must rehearse. **Does not own:** migration and runtime credentials ([security boundaries](security-boundaries.md)), ambiguous outcomes in general ([durability and recovery](durability-and-recovery.md)), the lifecycle of infrastructure operations ([observability and operability](observability-and-operability.md#infrastructure-lifecycle)), reproducible builds ([engineering environment](engineering-environment.md)), or what runs where ([deployment](../architecture/deployment.md)).

## Purpose

Let every application, schema and durable-execution change be delivered to development and release environments in a known order, with stored history preserved and running work unharmed.

## Required behavior

### Schema changes

- **An explicit step.** Schema changes are applied by a dedicated migration step, separate from application rollout and serialized per store. They are never applied at application startup or by an edit, and an application is admitted only against the schema it expects, or against a later one that only added to it.
- **History is exact.** Before applying anything, the applied migration history and the reviewed history of the build must agree wherever both have an entry; after applying, the full history is checked again before success is reported.
- **An earlier build can be brought back.** When the applied history holds the whole reviewed one and further entries, the database is ahead of the build: the migration step changes nothing, succeeds and says so. It cannot tell what the further entries did, so a person confirms that they only added something before the earlier build is deployed.
- **Incompatible changes are staged.** An incompatible change is delivered as expand, roll out compatible readers and writers, backfill, validate, then contract only after the old consumers are retired.
- **Backfills are bounded and resumable.** A backfill is explicitly authorized, keyed by stable progress identities, idempotent, and bounded in rows, time and locks per invocation. Writes arriving during it must stay compatible, or its final validation fails.
- **Unknown outcomes are reconciled.** An uncertain migration or backfill result is observed and reconciled before anything proceeds; it is never repeated blindly.
- **Occupied conversions preserve data.** Converting an occupied store to new credentials or topology preserves its rows, migration history and ownership, and stops on unknown state.

### Rollout

- **Old and new versions coexist.** During a rollout the old and new application versions both run correctly against the same schema.
- **Artifacts are identified by content.** A deployed artifact is identified by its immutable content identity, verified where it runs. A matching tag is not evidence, a stale artifact is never silently substituted, and a healthy probe does not prove which source revision is running.
- **One rollout owner.** Each environment has one authorized release rollout owner, which verifies the exact environment, resource ownership, credentials and artifact identity before mutating anything.
- **Checks bind to the candidate.** Release and workspace closure checks run against the exact candidate revision, including after source is relocated.

### Durable execution

- **Recorded shape changes are declared.** A change to the serialized data or the order of calls that durable execution records is declared to the consumers, who drain or pin in-flight executions before the changed code can run them. A change that alters neither needs no compatibility handling.
- **No incompatible replacement.** Changed code never replaces the code serving in-flight executions on the same work queue unless it replays their exact recorded history, with no new effects, before activation. Unknown in-flight executions block activation, and in-flight executions are never migrated automatically.

### Environment parity

- **The release path is rehearsed for real.** The release environment is deployed with the immutable artifacts, deployment definition and explicit migration step that a release uses, and is kept separate from daily development, which needs no orchestrator ([engineering environment](engineering-environment.md#required-behavior)).

## Invariants

- **Applied history is never rewritten.** Removing source never drops tables, erases records or reinterprets stored references.
- **Destructive rollback is not recovery.** No automatic down migration, store rewind or incompatible rollback is used to recover from a failed change.

## Not required

- Automatic migration of in-flight durable executions.
- A hosted production deployment: the release environment is the only deployment target today.

> **Needs clarification:** whether tenant isolation, egress control, retention, measured capacity and dependency assurance become standing release gates before production exposure, and in which concern each lives.
