# @offscreen/db-migrations

Drizzle migration generation and schema review helpers for Storyhand.

## Requirements

The requirement set of this tool, in the [requirement-set shape](../../.agents/rules/documentation.md#requirement-sets). That applied migration history is never rewritten and that removing source never drops data are system requirements in [compatibility and delivery](../../docs/system/compatibility-and-delivery.md#invariants). Applying migrations belongs to the [`@offscreen/db` runner](../../packages/foundation/db/REQUIREMENTS.md).

### Purpose

Generate schema migrations from the explicit registry of server-owned schema declarations, and check and review the migration history before it is applied. Consumers: developers and reviewers of schema changes.

### Required behavior

- Existing SQL migrations, applied journal identities and generator metadata are preserved byte for byte.
- Generation runs only on valid history: absent or invalid terminal metadata, or broken history, refuses it.
- The history check is offline. It validates the journal, SQL inventory, terminal snapshot and lineage, and never repairs metadata or inspects a database.
- The schema check compares an independently generated snapshot with the tracked terminal snapshot, so a schema that differs from its metadata fails.
- A custom SQL migration needs corresponding reviewed generator metadata before normal generation resumes.
- The whole history, applied to a real database, leaves exactly the tables of the terminal snapshot in the application's schemas. The schema `usage_archive` keeps earlier Usage records and is the one place for tables no code declares.
- Change review is read-only and needs no database. Its risk hints are heuristic: the absence of hints never means a migration is safe.

### Files

No service: the tool is commands in `scripts/` over drizzle-kit and one list of tables. `src/` is exactly these files, approved by the owner on 2026-12-23 ([what this section is](../../.agents/rules/service-structure.md#the-file-list)).

| Folder | Holds                                            | May import from |
| ------ | ------------------------------------------------ | --------------- |
| `./`   | The registry and the comparison of two snapshots | none            |

| File                          | Its job                                                                                                     | Must not hold                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `index.ts`                    | The registry: every table and relation of each owning package, by name, from which migrations are generated | A table declaration, which belongs to the package that owns it |
| `canonical-snapshot.rules.ts` | The digest under which two schema snapshots are the same schema                                             | Reading or generating a snapshot (`scripts/check-schema.mjs`)  |

### Invariants

- The registry composes server-owned declarations; it is not a runtime dependency of those owners.
- Generated SQL is not applied automatically: there is no automatic schema push and no automatic or destructive down migration.

### Not required

- Applying migrations, migration locking and ledger checks: [`@offscreen/db`](../../packages/foundation/db/REQUIREMENTS.md).
- An enforced approval gate: recovery and compatibility review remain human-owned.

## Commands

| Script                                                       | Purpose                                                                                                                                                                 |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm generate`                                              | Runs `check-history` first, then `drizzle-kit generate`. Refuses absent/invalid terminal metadata or broken history.                                                    |
| `pnpm check:history`                                         | Offline journal/SQL inventory, terminal snapshot and sparse lineage validation. Does not repair metadata or inspect a database.                                         |
| `pnpm check:schema`                                          | Runs Kit check and unchanged-schema generation against a byte-identical scratch copy, then compares an independent fresh snapshot with the tracked terminal snapshot.   |
| `pnpm test:unit --filter=@offscreen/db-migrations`           | Registry identity, history fixture, Writer regression and rolling guard tests (including real offline Kit generation).                                                  |
| `pnpm review:change -- --base <ref> [--head <ref>] [--json]` | Read-only migration **change review** between two git refs: historical integrity inventory, conservative lexical risk hints, and a human checklist. No database access. |

From the repository root:

```bash
pnpm --filter @offscreen/db-migrations review:change -- --base main
```

Lexical hints are heuristic (they may match SQL comments and miss dynamic SQL). **Absence of hints does not mean a migration is safe.** There is no automatic down migration or enforced approval gate in this package.

Authority: [Requirements](#requirements) and [schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes) — schema review covers historical integrity and lexical risk hints; recovery and compatibility remain human-owned.

## Recovery and ordinary schema changes

Migrations live in [`packages/foundation/db/migrations/`](../../packages/foundation/db/migrations/), starting from `0000_initial.sql`, and are generated from the registry in `src/index.ts`. The terminal snapshot and `test/fixtures/schema-baseline.json` digest track the live registry. Review generated SQL before applying to an owned disposable or dev-slot database. A custom SQL schema change needs corresponding reviewed generator metadata before normal generation resumes.

## Schema change PR template

Copy into your PR description when adding migrations:

```markdown
## Schema change review

- **Owner:**
- **Change reason:**
- **Recovery strategy:** (how to detect failure and what durable state remains)
- **Rollout ordering:** (app vs migration Job vs mixed-version window)
- **Affected tables / estimated rows:**
- **Disposable proof:** (commands or evidence run against a throwaway database)
- **Reviewer:** (optional locally; not enforced by tooling)

### New migrations (from `review:change`)

- Tags:
- Integrity: `pnpm --filter @offscreen/db-migrations review:change -- --base <integration-ref>`
- Metadata: `pnpm --filter @offscreen/db-migrations check:history`

### Manual checklist

- [ ] Locking / table rewrite
- [ ] Existing data backfill or constraint impact
- [ ] Mixed-version / API compatibility
- [ ] Recovery if migration fails mid-flight
- [ ] Transaction / lock interaction with operations channel
- [ ] Expected verification after apply
```
