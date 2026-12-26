# tools/db-migrations requirements

- **ID prefix:** `MIG`
- **Kind:** tool
- **Owns:** the list of tables that the migrations are generated from, and the commands that generate a migration, check the history of migrations and show a reviewer what a new one may do.
- **Does not own:** the history itself and applying it ([db](../../packages/foundation/db/REQUIREMENTS.md)), the declaration of a table (the package that owns it), or the approval of a change (its reviewer).

## Purpose

A change to the structure of the database is made as a migration: a file of SQL that is generated, reviewed and then applied once to each database.
This tool generates it from the tables that the packages declare, and checks it before it is applied ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)).
Consumers: developers and reviewers of a schema change, and `@offscreen/db`, which applies the result.

## Promises

- **MIG-P1** **The history stays whole.** A new migration is added behind the earlier ones and leaves them as they are. A history with a piece missing, damaged or out of order is refused. An earlier migration whose SQL or place was changed is named when somebody compares two commits; nothing makes that comparison by itself yet.
  For: [applied history is never rewritten](../../docs/system/compatibility-and-delivery.md#invariants), [db](../../packages/foundation/db/REQUIREMENTS.md) (DB-26, DB-33).
- **MIG-P2** **The database gets the tables that the packages declare.** A table that a package adds, changes or removes without a migration is found before the change is accepted, and no table is left that nobody declares, except in the one place kept for old records.
  For: [an application meets the schema it expects](../../docs/system/compatibility-and-delivery.md#schema-changes), [Model Execution](../../packages/ai/model-execution/REQUIREMENTS.md) (MEX-170), [Billing](../../packages/commerce/billing/REQUIREMENTS.md).
- **MIG-P3** **A reviewer sees what a change may do.** Before a migration is applied, a reviewer can see which risky steps its SQL seems to hold and what to check by hand. The tool never says that a migration is safe, and never applies one.
  For: [an explicit step, and a reviewed history](../../docs/system/compatibility-and-delivery.md#schema-changes).
- **MIG-P4** **A change keeps what people have stored.** When a migration moves stored records to another place, they all arrive, and what was erased stays erased. If something is not as the migration expects, it stops and changes nothing.
  For: [occupied conversions preserve data](../../docs/system/compatibility-and-delivery.md#schema-changes), [Text Versioning](../../packages/foundation/text-versioning/REQUIREMENTS.md), [Model Execution](../../packages/ai/model-execution/REQUIREMENTS.md).

## Interface

### Offers

| Name                                           | Kind    | Statements               |
| ---------------------------------------------- | ------- | ------------------------ |
| `generate`                                     | command | MIG-3, MIG-4             |
| `check:history`                                | command | MIG-5 to MIG-7, MIG-19   |
| `check:schema`                                 | command | MIG-7, MIG-8, MIG-19     |
| `review:change --base <ref> [--head] [--json]` | command | MIG-10 to MIG-16, MIG-19 |
| `src/index.ts`, the registry of tables         | module  | MIG-1, MIG-2             |

### Errors

| Error                                       | Means                                                  | What changed                   | Statements     |
| ------------------------------------------- | ------------------------------------------------------ | ------------------------------ | -------------- |
| `check:history` or `check:schema`, status 1 | The history is damaged, or is not what is declared     | Nothing                        | MIG-5 to MIG-8 |
| `generate`, a status other than 0           | The history was refused, or the generator failed       | Nothing if history was refused | MIG-3          |
| `review:change`, status 1                   | The change breaks the history; each reason is one line | Nothing                        | MIG-10, MIG-11 |
| `review:change`, status 2                   | Nothing was compared; the reason is named              | Nothing                        | MIG-12         |

### Configuration

None: every command reads the files and commits of the repository, and no setting.

## Required behavior

### The list of tables

- **MIG-1** The registry holds each table that a package declares under its `./db` entry exactly once, as that package's own object, and no other table.
  Without it, a table would get no migration, or one from a copy that its package does not use. (for MIG-P2)
- **MIG-2** The registry also holds the relations that a package declares. (no reason found)

### Generating

- **MIG-3** `generate` first judges the history as `check:history` does; if that refuses, nothing is generated. (inspection)
  Without it, a migration would hold the difference to a wrong picture of the database. (for MIG-P2)
- **MIG-4** Generating adds a migration and leaves the SQL, the journal entry and the snapshot of every earlier one byte for byte as they were. (inspection) (for MIG-P1)

### Checking the history

The journal lists the migrations in their order. The snapshot of a migration describes the whole schema after it. `check:schema` begins with this same check.

- **MIG-5** If an entry of the journal is malformed, or out of order in its number or its time, the history is refused. (for MIG-P1)
- **MIG-6** If a file of SQL has no entry in the journal, or an entry has no file, the history is refused. (for MIG-P1)
- **MIG-7** If a snapshot is malformed, belongs to no migration or does not continue the one before it, or if the first or the last migration has none, the history is refused.
  This holds for SQL written by hand too: without its snapshot, the next generated migration would repeat or undo it. (for MIG-P2)

### Comparing the history with the declared tables

- **MIG-8** If the declared tables, with their columns, keys, indexes and rules, are not those of the last snapshot, `check:schema` refuses. (for MIG-P2)
- **MIG-9** The whole history, applied to a real database, leaves exactly the declared tables.
  Only the schema `usage_archive`, which keeps earlier records of Usage, holds tables that no package declares. (for MIG-P2)

### Reviewing a change

`review:change` compares two commits, the base and the head.

- **MIG-10** If the journal entry or the SQL of a migration that the base holds is changed or missing in the head, the review names that migration and refuses. (for MIG-P1)
- **MIG-11** If a migration that the head adds has an entry without SQL, SQL without an entry, or a gap in its number, the review names it and refuses. (for MIG-P1)
- **MIG-12** If the arguments are incomplete, a commit cannot be found, or the base is not an ancestor of the head, the review says so and gives no verdict on the history.
  Without it, a comparison that never took place would look like a good one. (for MIG-P1, MIG-P3)
- **MIG-13** For each added migration the review names the kinds of risky SQL that its text holds, such as `DROP` or `ALTER TABLE`, and what to check by hand because of them.
  A word in a comment counts too. (for MIG-P3)
- **MIG-14** The review says of every added migration that its hints are only a guess from the words, and that a migration without hints is not thereby safe. (for MIG-P3)
- **MIG-15** The review prints a digest of the SQL of an added migration, never the SQL itself. (no reason found)
- **MIG-16** If the last migration of the head has no snapshot, the review warns and does not refuse. (no reason found)

### Stored data

These hold for the SQL of a migration, most of all where it is written by hand.

- **MIG-17** When a migration moves stored records or texts to another place, each arrives with its content and its owner, and what was erased stays erased. (for MIG-P4)
- **MIG-18** If stored data is not as a migration expects, the migration stops with the reason, and the database is as it was before the run. (for MIG-P4)

## Services

None: the tool is commands for a developer; it has no operation of a server.

## Files

Paths are relative to `src/` ([what this section is](../../.agents/rules/service-structure.md#the-file-list)).

| Folder | Holds                                            | May import from |
| ------ | ------------------------------------------------ | --------------- |
| `./`   | The registry and the comparison of two snapshots | none            |

| File                          | Its job                                                                       | Must not hold                                                  |
| ----------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `index.ts`                    | The registry: every table and relation, by name and by package (MIG-1, MIG-2) | A table declaration, which belongs to the package that owns it |
| `canonical-snapshot.rules.ts` | The digest under which two snapshots are the same schema (MIG-8)              | Reading or generating a snapshot (`scripts/check-schema.ts`)   |

The commands are beside `src/`:

- `drizzle.config.ts`: tells the generator where the registry and the history are; no table.
- `scripts/check-history.ts`: `check:history` (MIG-5 to MIG-7); no generator and no Git.
- `scripts/check-schema.ts`: `check:schema` (MIG-8, MIG-19); no rule about the journal.
- `scripts/review-change.ts`: `review:change`, its arguments and the order of its steps (MIG-12, MIG-16); no wording of the output.
- `scripts/history-checks.ts`: what refuses a change (MIG-10, MIG-11); no reading of arguments.
- `scripts/migration-hints.ts`: the risky words and what each asks a person to check (MIG-13, MIG-14); no refusal.
- `scripts/review-output.ts`: the review as text or as JSON (MIG-15); no judgement.
- `scripts/git-history.ts`: reads the journal and files of a commit; no comparison.

## Owned data

None: the tool stores nothing of its own; the history that it reads and adds to belongs to [db](../../packages/foundation/db/REQUIREMENTS.md#owned-data).

## Invariants

- **MIG-19** `check:history`, `check:schema` and `review:change` leave the history as it was, whether they accept or refuse, and repair nothing.
  Without it, a check would hide the damage that it is there to find. (for MIG-P1)
- **MIG-20** No command of this tool opens a database, applies a migration or undoes one. (inspection)
  Without it, a migration could reach a database before anybody has reviewed it. (for MIG-P3)

## Bounds

None: the commands work on the files of one repository, and a person waits for each and can stop it.

## Best effort

None: a command does its work or ends with a status other than zero; that the hints are a guess is MIG-14.

## Concerns

| Concern                   | Answer                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| Authorization             | None: a developer's commands run with the developer's rights and reach no database (MIG-20).            |
| Untrusted input           | MIG-12; the rest is the repository's own files.                                                         |
| Secrets and personal data | None: no command reads a secret or a database (MIG-20).                                                 |
| Concurrent calls          | None: each check only reads (MIG-19); two branches that both add a migration meet when Git merges them. |
| Repetition and retry      | MIG-8: generating again without a change adds nothing.                                                  |
| A dependency fails        | MIG-12 for Git; a generator that fails ends the command with its status.                                |
| Atomicity                 | MIG-18                                                                                                  |
| Retention and erasure     | MIG-17, MIG-9 for `usage_archive`                                                                       |
| Telemetry                 | None: the commands print to their caller only.                                                          |
| Paid or external calls    | None: nothing outside the repository is called.                                                         |

## Not required

- Applying migrations, their lock and the ledger of what was applied: [db](../../packages/foundation/db/REQUIREMENTS.md).
- A gate that asks for an approval: whether a change is compatible and how to recover from it is for its reviewer.
- A migration that undoes another: [destructive rollback is not recovery](../../docs/system/compatibility-and-delivery.md#invariants).

## Open questions

### Defects to fix

- **MIG-P1:** nothing finds a rewritten migration by itself. `check:history` accepts a history whose first file of SQL was edited, because it looks at the journal and not at what the text was before. Only `review:change` compares the text, and neither CI nor a hook runs it. The next database that has the old text then refuses every migration (DB-26). Recommended: run `review:change` against `origin/main` in CI. Decides: the tech lead. Waits: MIG-P1.
- **MIG-10:** the review does not look at the snapshots of earlier migrations, so a rewritten one is not named. `check:history` finds it only when its identity changes.
- **MIG-16:** the warning names an old work item, `DBOPS01`, that tells a reader nothing.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **MIG-2:** what goes wrong without the relations? The generator makes nothing from them, and only the tables of sign-in have any. Recommended: take them out of the registry.
- **MIG-15:** who is hurt when the review prints the SQL? It stands in the same commit for everybody to read. Recommended: keep the short output and give up the statement.
- **MIG-16:** why only a warning, when `check:history` refuses the same history? Recommended: refuse here too, or leave it to `check:history`.
- **MIG-9:** do the columns, keys and rules of a migrated database agree with the declarations? The test compares the names of the tables only, and MIG-8 compares the declarations with the snapshot, not with a database. A mistake in SQL written by hand could pass both. Recommended: compare the columns and the constraints in the same test.
- **MIG-1:** a new package whose tables nobody registers is not found here, because the test names the packages by hand. Its own integration tests fail, for want of the table.
- **MIG-17, MIG-18:** the tests here rehearse the move of the stored texts and of the model calls, and a few smaller changes. Nothing asks for such a rehearsal when somebody writes the next migration that moves data. Recommended: a line in the [data conventions](../../.agents/rules/stack-data.md#migrations).
- The test data `test/fixtures/schema-baseline.json` is a second copy of the last snapshot, renewed by hand with each migration. MIG-8 already proves what it shows. Recommended: delete it with its two tests.
