# @offscreen/db-migrations

Drizzle migration generation and schema review helpers for Storyhand.

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md). What each folder of `src/` is for is in its [Folders](REQUIREMENTS.md#folders).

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
pnpm --filter @offscreen/db-migrations review:change -- --base "$(git merge-base origin/main HEAD)"
```

Lexical hints are heuristic (they may match SQL comments and miss dynamic SQL). **Absence of hints does not mean a migration is safe** ([MIG-14](REQUIREMENTS.md#reviewing-a-change)). Recovery and compatibility are for the reviewer.

## Files

Beside `src/`:

- `migrations/`: the history (MIG-25), generated, or written by hand into a new migration; no code.
- `drizzle.config.ts`: tells the generator where the registry and the history are; no table.
- `scripts/check-history.ts`: `check:history` (MIG-5 to MIG-7, MIG-23); no generator and no Git.
- `scripts/check-schema.ts`: `check:schema` (MIG-8, MIG-19); no rule about the journal.
- `scripts/review-change.ts`: `review:change`, its arguments and the order of its steps (MIG-12, MIG-16); no wording of the output.
- `scripts/history-checks.ts`: what refuses a change (MIG-10, MIG-11, MIG-24); no reading of arguments.
- `scripts/migration-hints.ts`: the risky words and what each asks a person to check (MIG-13, MIG-14); no refusal.
- `scripts/review-output.ts`: the review as text or as JSON (MIG-13, MIG-14); no judgement.
- `scripts/git-history.ts`: reads the journal and files of a commit; no comparison.

## Recovery and ordinary schema changes

Migrations live in [`migrations/`](migrations), starting from `0000_initial.sql`: the journal `meta/_journal.json`, one SQL file for each entry and the snapshots, which are input of the generator and not deployment history. They are generated from the registry in `src/index.ts`. The terminal snapshot and `test/fixtures/schema-baseline.json` digest track the live registry. Review generated SQL before applying to an owned disposable or dev-slot database. A migration written by hand needs its snapshot too, reviewed with it ([MIG-7](REQUIREMENTS.md#checking-the-history)).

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
- Integrity: `pnpm --filter @offscreen/db-migrations review:change -- --base "$(git merge-base origin/main HEAD)"`
- Metadata: `pnpm --filter @offscreen/db-migrations check:history`

### Manual checklist

- [ ] Locking / table rewrite
- [ ] Existing data backfill or constraint impact
- [ ] Mixed-version / API compatibility
- [ ] Recovery if migration fails mid-flight
- [ ] Transaction / lock interaction with operations channel
- [ ] Expected verification after apply
```
