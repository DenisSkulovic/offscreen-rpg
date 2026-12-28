# tools/db-migrations requirements

- **ID prefix:** `MIG`
- **Kind:** tool
- **Owns:** the application's history of migrations, the list of tables that the migrations are generated from, and the commands that generate a migration, check the history of migrations and show a reviewer what a new one may do; and what the SQL of a migration must do with stored records.
- **Does not own:** applying the history ([db](../../packages/foundation/db/REQUIREMENTS.md)), the declaration of a table (the package that owns it), or the approval of a change (its reviewer).

## Purpose

A change to the structure of the database is made as a migration: a file of SQL that is generated, reviewed and then applied once to each database.
This tool generates it from the tables that the packages declare, and checks it before it is applied ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)).
Consumers: developers and reviewers of a schema change, and `@offscreen/db`, which applies the result.

## Promises

- **MIG-P1** **The history stays whole.** A new migration is added behind the earlier ones and leaves them as they are. A history with a piece missing, damaged or out of order is refused. Nobody can rewrite, remove or reorder an earlier migration unseen: such a change is refused.
  For: [applied history is never rewritten](../../docs/system/compatibility-and-delivery.md#invariants), [db](../../packages/foundation/db/REQUIREMENTS.md) (DB-26).
- **MIG-P2** **The database gets the tables that the packages declare.** A table that a package adds, changes or removes without a migration is found before the change is accepted, and no table is left that nobody declares, except the old records of Usage, which are kept apart.
  For: [an application meets the schema it expects](../../docs/system/compatibility-and-delivery.md#schema-changes), [Model Execution](../../packages/ai/model-execution/REQUIREMENTS.md) (MEX-170), [Image Jobs](../../packages/ai/image-jobs/REQUIREMENTS.md) (IMJ-77), [Billing](../../packages/commerce/billing/REQUIREMENTS.md).
- **MIG-P3** **A reviewer sees what a change may do.** Before a migration is applied, a reviewer can see which risky steps its SQL seems to hold and what to check by hand. The tool never says that a migration is safe, and never applies one.
  For: [an explicit step, and a reviewed history](../../docs/system/compatibility-and-delivery.md#schema-changes).
- **MIG-P4** **A change keeps what people have stored.** When a migration moves stored records to another place, they all arrive, and what was erased stays erased. If something is not as the migration expects, it stops and changes nothing.
  For: [occupied conversions preserve data](../../docs/system/compatibility-and-delivery.md#schema-changes), [Text Versioning](../../packages/foundation/text-versioning/REQUIREMENTS.md), [Model Execution](../../packages/ai/model-execution/REQUIREMENTS.md), [Image Jobs](../../packages/ai/image-jobs/REQUIREMENTS.md).

## Interface

### Offers

| Name                                           | Kind    | Statements                               |
| ---------------------------------------------- | ------- | ---------------------------------------- |
| `generate`                                     | command | MIG-3, MIG-4, MIG-22                     |
| `check:history`                                | command | MIG-5 to MIG-7, MIG-19, MIG-23           |
| `check:schema`                                 | command | MIG-7, MIG-8, MIG-19                     |
| `review:change --base <ref> [--head] [--json]` | command | MIG-10 to MIG-14, MIG-16, MIG-19, MIG-24 |
| `src/index.ts`, the registry of tables         | module  | MIG-1, MIG-2                             |

### Errors

| Error                                       | Means                                                  | What changed                   | Statements             |
| ------------------------------------------- | ------------------------------------------------------ | ------------------------------ | ---------------------- |
| `check:history` or `check:schema`, status 1 | The history is damaged, or is not what is declared     | Nothing                        | MIG-5 to MIG-8         |
| `generate`, a status other than 0           | The history was refused, or the generator failed       | Nothing if history was refused | MIG-3                  |
| `review:change`, status 1                   | The change breaks the history; each reason is one line | Nothing                        | MIG-10, MIG-11, MIG-24 |
| `review:change`, status 2                   | Nothing was compared; the reason is named              | Nothing                        | MIG-12                 |

### Configuration

None: every command reads the files and commits of the repository, and no setting.

## Required behavior

- The **journal** is the list of the migrations in their order, each with its number, its time and its name.
- A **snapshot** is the generator's description of the whole schema after one migration.
- A **relation** tells the query library how two tables belong together; the database knows nothing of it.
- The **base** and the **head** are the two commits that a review compares: the one before the change and the one with it.

### The list of tables

- **MIG-1** The registry holds each table that a package offers under its import path `./db` exactly once, and no other table; it takes the package's declaration itself, never a copy.
  Without it, a table would get no migration, or one from a declaration that its package does not use. (for MIG-P2)
- **MIG-2** The registry also holds the relations that a package declares. (no reason found)

### Generating

- **MIG-3** `generate` first judges the history as `check:history` does; if that refuses, nothing is generated. (inspection)
  Without it, a migration would hold the difference to a wrong picture of the database, and one more would stand on a damaged history. (for MIG-P1, MIG-P2)
- **MIG-4** Generating adds a migration and leaves the SQL, the journal entry and the snapshot of every earlier one byte for byte as they were. (inspection) (for MIG-P1)
- **MIG-22** If the declared tables have not changed, generating adds no migration and changes no file.
  Without it, every run would add an empty migration to be applied. (for MIG-P1)

### Checking the history

`check:schema` begins with this same check.

- **MIG-5** If an entry of the journal is malformed, or out of order in its number or its time, the history is refused. (for MIG-P1)
- **MIG-6** If a file of SQL has no entry in the journal, or an entry has no file, the history is refused. (for MIG-P1)
- **MIG-7** If a snapshot is malformed, belongs to no migration or does not name the snapshot before it as its predecessor, or if the first or the last migration has none, the history is refused.
  This holds for SQL written by hand too: without its snapshot, the next generated migration would repeat or undo it. (for MIG-P2)
- **MIG-23** A migration between the first and the last may have no snapshot, if the next snapshot names the last one there is. (no reason found)

### Comparing the history with the declared tables

- **MIG-8** If the declared tables, with their columns, keys, indexes and check constraints, are not those of the last snapshot, `check:schema` refuses. (for MIG-P2)
- **MIG-9** The whole history, applied to a real database, leaves exactly the declared tables.
  Besides the ledger of [db](../../packages/foundation/db/REQUIREMENTS.md) (DB-34), only the schema `usage_archive`, which keeps earlier records of Usage, holds tables that no package declares. (for MIG-P2)

### Reviewing a change

- **MIG-10** If the journal entry or the SQL of a migration that the base holds is changed in the head, or its SQL is missing there, the review names that migration and refuses. (for MIG-P1)
- **MIG-24** If the journal of the head is shorter than that of the base, the review refuses and says how many entries each has. (for MIG-P1)
- **MIG-21** A change that rewrites an earlier migration is refused before it is merged. (not built)
  Without it, only a reviewer who runs the review finds it. (for MIG-P1)
- **MIG-11** If a migration that the head adds has an entry without SQL, SQL without an entry, or a gap in its number, the review names it and refuses. (for MIG-P1)
- **MIG-12** If the arguments are incomplete, a commit cannot be found, or the base is not an ancestor of the head, the review says so and gives no verdict on the history.
  Without it, a comparison that never took place would look like a good one. (for MIG-P1, MIG-P3)
- **MIG-13** For each added migration the review names the kinds of risky SQL that its text holds, such as `DROP` or `ALTER TABLE`, and what to check by hand because of them.
  A word in a comment counts too. (for MIG-P3)
- **MIG-14** The review says of every added migration that its hints are only a guess from the words, and that a migration without hints is not thereby safe. (for MIG-P3)
- **MIG-16** If the last migration of the head has no snapshot, the review warns and does not refuse. (no reason found)

### Stored data

These hold for the SQL of a migration, most of all where it is written by hand.

- **MIG-17** When a migration moves stored records or texts to another place, each arrives with its content and its owner, and what was erased stays erased. (for MIG-P4)
- **MIG-18** If stored data is not as a migration expects, the migration stops with the reason, and the database is as it was before the run. (for MIG-P4)
- **MIG-26** What a migration's own `RAISE` names is printed to the operator ([DB-82](../../packages/foundation/db/REQUIREMENTS.md#applying-migrations)), so it holds counts, names of ours and ids of records, never other content of a row or anything a person wrote. (inspection)
  Without it, a private text would reach the output of a release. (for MIG-P4)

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
| `canonical-snapshot.rules.ts` | The fingerprint under which two snapshots are the same schema (MIG-8)         | Reading or generating a snapshot (`scripts/check-schema.ts`)   |

The commands are beside `src/`:

- `migrations/`: the history (MIG-25), generated, or written by hand into a new migration; no code.
- `drizzle.config.ts`: tells the generator where the registry and the history are; no table.
- `scripts/check-history.ts`: `check:history` (MIG-5 to MIG-7, MIG-23); no generator and no Git.
- `scripts/check-schema.ts`: `check:schema` (MIG-8, MIG-19); no rule about the journal.
- `scripts/review-change.ts`: `review:change`, its arguments and the order of its steps (MIG-12, MIG-16); no wording of the output.
- `scripts/history-checks.ts`: what refuses a change (MIG-10, MIG-11, MIG-24); no reading of arguments.
- `scripts/migration-hints.ts`: the risky words and what each asks a person to check (MIG-13, MIG-14); no refusal.
- `scripts/review-output.ts`: the review as text or as JSON (MIG-13, MIG-14); no judgement.
- `scripts/git-history.ts`: reads the journal and files of a commit; no comparison.

## Owned data

The history is in `migrations/`: its journal `meta/_journal.json`, one file of SQL for each entry, and the snapshots. Tables in it belong to the packages that declare them.

| Data                         | Kept until | Erased by | Statements |
| ---------------------------- | ---------- | --------- | ---------- |
| The history in `migrations/` | Always     | Nobody    | MIG-25     |

- **MIG-25** The history is the one application migration stream for every package that declares tables.
  Once an entry is applied to any database, it is never edited, reordered or removed, by hand either ([applied history is never rewritten](../../docs/system/compatibility-and-delivery.md#invariants)).
  `review:change` (MIG-10) finds a change, when a reviewer runs it. (inspection) (for MIG-P1)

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
| Secrets and personal data | MIG-26; no command reads a secret or a database (MIG-20).                                               |
| Concurrent calls          | None: each check only reads (MIG-19); two branches that both add a migration meet when Git merges them. |
| Repetition and retry      | MIG-22                                                                                                  |
| A dependency fails        | MIG-12 for Git; a generator that fails ends the command with its status.                                |
| Atomicity                 | MIG-18                                                                                                  |
| Retention and erasure     | MIG-17, MIG-9 for `usage_archive`                                                                       |
| Telemetry                 | None: the commands print to their caller only.                                                          |
| Paid or external calls    | None: nothing outside the repository is called.                                                         |

## Not required

- Applying migrations, their lock and the ledger of what was applied: [db](../../packages/foundation/db/REQUIREMENTS.md).
- Comparing the rights and triggers that a migration writes by hand with the declarations: no command here sees them; they are shown by the tests of the package that relies on them.
- A gate that asks for an approval: whether a change is compatible and how to recover from it is for its reviewer.
- A migration that undoes another: [destructive rollback is not recovery](../../docs/system/compatibility-and-delivery.md#invariants).

## Open questions

### Defects to fix

- **MIG-21:** an earlier migration whose SQL was edited passes every check that runs by itself: `check:history` accepts it, and neither CI nor a hook runs `review:change`. A changed journal is noticed, because a test holds its fingerprint (MIG-25). The next database that has the old text then refuses every migration (DB-26). Target: CI runs the review from the base commit of the pull request, or from the commit before a push, to the head, with the full history, and fails on status 1 and on status 2. Not from `origin/main`: for a branch behind it, that ends with status 2.
- **MIG-24:** the review does not name the entries that are missing. Target: it names each.
- **MIG-10:** the snapshots of earlier migrations are not compared, so a rewritten one is not named. Target: they are compared too.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

These are decided and wait to be built:

- **MIG-2:** the relations leave the registry, and the statement goes with them. The generator makes nothing from them.
- **MIG-16:** the review leaves a missing snapshot to `check:history`, which refuses it. The warning goes, and with it the name of an old work item, `DBOPS01`, that it prints.
- **MIG-9:** the test compares only the names of the tables. It will also compare the columns, whether each may be empty, and the names of the constraints and indexes, because a mistake in SQL written by hand can pass MIG-8.
- **MIG-1:** the test names the packages by hand and so misses a new one. It will find every package that offers `./db` by itself.
- **MIG-17, MIG-18:** the tests rehearse the move of the stored texts and of the model calls, and a few smaller changes, but nothing asks for a rehearsal of the next one. The [data conventions](../../.agents/rules/stack-data.md#migrations) will.
- **MIG-8:** `test/fixtures/schema-baseline.json`, a second copy of the last snapshot that is renewed by hand, goes with its tests. A small spec of `canonical-snapshot.rules.ts` stays.
- **MIG-23:** a migration in the middle without a snapshot will be refused like any other. Today each has one, and nobody was found who needs the exception.
