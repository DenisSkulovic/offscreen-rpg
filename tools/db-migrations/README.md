# @offscreen/db-migrations

Drizzle migration generation and schema review helpers for Offscreen RPG.

## Commands

| Script | Purpose |
| --- | --- |
| `pnpm generate` | Runs `check-history` first, then `drizzle-kit generate`. Refuses absent/invalid terminal metadata or broken history. |
| `pnpm check:history` | Offline journal/SQL inventory, terminal snapshot and sparse lineage validation. Does not repair metadata or inspect a database. |
| `pnpm check:schema` | Runs Kit check and unchanged-schema generation against a byte-identical scratch copy, then compares an independent fresh snapshot with the tracked terminal snapshot. |
| `pnpm test` | Registry identity, historical fixture, Writer regression and rolling guard tests (including real offline Kit generation). |
| `pnpm review:change -- --base <ref> [--head <ref>] [--json]` | Read-only migration **change review** between two git refs: historical integrity inventory, conservative lexical risk hints, and a human checklist. No database access. |

From the repository root:

```bash
pnpm --filter @offscreen/db-migrations review:change -- --base main
```

Lexical hints are heuristic (they may match SQL comments and miss dynamic SQL). **Absence of hints does not mean a migration is safe.** There is no automatic down migration or enforced approval gate in this package.

Authority: [Controlled database operations](../../docs/technical/platform/database-operations.md) — schema review covers historical integrity and lexical risk hints; recovery and compatibility remain human-owned.

## Recovery and ordinary schema changes

The recovered `0024_snapshot.json` is the declaration-derived terminal checkpoint for the existing 25-migration history, not a new applied migration. The extraction fixture is immutable provenance; it is no longer the ongoing generator comparison authority. Generation does not require fabricated snapshots for the historical gaps. Preserve existing SQL, journal prefix and snapshot bytes, serialize migration writers and review the new SQL before applying it to an owned disposable database. A custom SQL schema change needs corresponding reviewed generator metadata before normal generation resumes.

Pinned Drizzle Kit 0.31.10 emits the composite `storyteller_current_owner_grant_run_account_fk` before its referenced standalone unique index `storyteller_run_id_account` in a fresh full-schema migration. The native recovery specimen explicitly reordered that one statement, retaining the original generated SQL as evidence. Do not apply an unreviewed full-schema generation or assume generated SQL is automatically executable; the ordinary additive specimen passed without correction. This does not change deployed history or permit automatic database push.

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