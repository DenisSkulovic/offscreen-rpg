# @offscreen/db-migrations

Drizzle migration generation and schema review helpers for Storyhand.

## Requirements

The requirement set of this tool, in the [requirement-set shape](../../.agents/rules/documentation.md#requirement-sets). That applied migration history is never rewritten and that removing source never drops data are system requirements in [compatibility and delivery](../../docs/system/compatibility-and-delivery.md#invariants). Applying migrations belongs to the [`@offscreen/db` runner](../../packages/foundation/db/REQUIREMENTS.md).

### Purpose

Generate schema migrations from the explicit registry of server-owned schema declarations, and check and review the migration history before it is applied. Consumers: developers and reviewers of schema changes.

### Required behavior

- Existing SQL migrations, applied journal identities and generator metadata are preserved byte for byte.
- Generation runs only on valid history: absent or invalid terminal metadata, or broken history, refuses it.
- The history check is offline. It validates the journal, SQL inventory, terminal snapshot and lineage, and never repairs metadata or inspects a database (only the text store preflight reads one).
- The schema check compares an independently generated snapshot with the tracked terminal snapshot, so a schema that differs from its metadata fails.
- A custom SQL migration needs corresponding reviewed generator metadata before normal generation resumes.
- The text store preflight (`pnpm preflight:text-store before|after`, connection url in `TEXT_STORE_PREFLIGHT_URL`) is the one command that reads a database. It runs in a read only transaction, refuses a writable one, and prints counts only: before the cutover (migration 0027) the rows on which its stop checks and assertions would fail, after it every stored text decoded and digest-checked per scope kind. It exits non-zero on any such row, corrupt text or missing text.
- Change review is read-only and needs no database. Its risk hints are heuristic: the absence of hints never means a migration is safe.

### Invariants

- The registry composes server-owned declarations; it is not a runtime dependency of those owners.
- Generated SQL is not applied automatically: there is no automatic schema push and no automatic or destructive down migration.

### Not required

- Applying migrations, migration locking and ledger checks: [`@offscreen/db`](../../packages/foundation/db/REQUIREMENTS.md).
- An enforced approval gate: recovery and compatibility review remain human-owned.

## Commands

| Script | Purpose |
| --- | --- |
| `pnpm generate` | Runs `check-history` first, then `drizzle-kit generate`. Refuses absent/invalid terminal metadata or broken history. |
| `pnpm check:history` | Offline journal/SQL inventory, terminal snapshot and sparse lineage validation. Does not repair metadata or inspect a database. |
| `pnpm check:schema` | Runs Kit check and unchanged-schema generation against a byte-identical scratch copy, then compares an independent fresh snapshot with the tracked terminal snapshot. |
| `pnpm test:unit --filter=@offscreen/db-migrations` | Registry identity, history fixture, Writer regression and rolling guard tests (including real offline Kit generation). |
| `pnpm preflight:text-store before\|after` | Read-only reconciliation of the text store cutover; needs `TEXT_STORE_PREFLIGHT_URL`. Counts only; run it against a real database only when authorized. |
| `pnpm review:change -- --base <ref> [--head <ref>] [--json]` | Read-only migration **change review** between two git refs: historical integrity inventory, conservative lexical risk hints, and a human checklist. No database access. |

From the repository root:

```bash
pnpm --filter @offscreen/db-migrations review:change -- --base main
```

Lexical hints are heuristic (they may match SQL comments and miss dynamic SQL). **Absence of hints does not mean a migration is safe.** There is no automatic down migration or enforced approval gate in this package.

Authority: [Requirements](#requirements) and [schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes) — schema review covers historical integrity and lexical risk hints; recovery and compatibility remain human-owned.

## Recovery and ordinary schema changes

Migrations live in [`packages/foundation/db/migrations/`](../../packages/foundation/db/migrations/), starting from `0000_initial.sql`, and are generated from the registry in `src/registry/`. The terminal snapshot and `test/fixtures/schema-baseline.json` digest track the live registry. Review generated SQL before applying to an owned disposable or dev-slot database. A custom SQL schema change needs corresponding reviewed generator metadata before normal generation resumes.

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