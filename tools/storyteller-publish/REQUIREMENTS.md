# tools/storyteller-publish requirements

- **ID prefix:** `PUB`
- **Kind:** tool
- **Owns:** the operator's command that checks the built-in Storytellers in a content folder, publishes them, and takes one out of use or brings it back.
- **Does not own:** what a release is, its digest and how it is stored ([Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md)), what a valid skill is ([Agents](../../packages/ai/agents/REQUIREMENTS.md#skills)), the texts themselves ([`content/storyteller`](../../content/storyteller)), who may reach the database ([db](../../packages/foundation/db/REQUIREMENTS.md)).

## Purpose

This command brings the reviewed [built-in Storytellers](../../docs/product/storyteller/profiles-and-settings.md#profiles) of a commit into a database, so that everybody can choose them.
Consumers: an operator, and the local development start (`pnpm dev:play prepare`).

## Promises

- **PUB-P1** **What was reviewed is what goes out.** The command publishes the texts of the folder exactly as they stand there. When one of them is damaged, missing or not the one that was recorded for it, nothing of the folder is published.
  For: [built-in update](../../docs/product/storyteller/profiles-and-settings.md#profiles), [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md) (STL-P8).
- **PUB-P2** **Nothing happens by mistake.** A folder can be checked without touching the database, and a mistyped command is refused before anything begins.
  For: [operators inspect before they change anything](../../docs/product/policies/operator-authority.md#acting).
- **PUB-P3** **The operator learns what became of each one.** Every Storyteller gets its own answer: published, there already, refused, not published, or unknown. A release whose fate is unknown is looked up, an unknown archiving is only reported, and neither is sent again by itself. One that fails does not hold up the others. A run counts as a success only when all of it is.
  For: [a result is shown as it actually is](../../docs/product/policies/operator-authority.md#acting), [unknown outcomes are read, never repeated](../../docs/system/durability-and-recovery.md#required-behavior), [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md) (STL-P8).
- **PUB-P4** **A built-in Storyteller can be taken out of use and brought back.** Either is one command for one Storyteller, and says whether it changed anything. Who did it is printed and not recorded yet.
  For: [archive](../../docs/product/storyteller/profiles-and-settings.md#profiles), [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md) (STL-28, STL-90).
- **PUB-P5** **No secret is printed.** What the command prints names what is wrong, and never a password, the address of the database or what was sent to it. An address that is typed by mistake as an argument or a folder is still repeated.
  For: [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).

## Interface

### Offers

| Name                                                             | Kind    | Statements                    |
| ---------------------------------------------------------------- | ------- | ----------------------------- |
| `check <content-dir>`                                            | command | PUB-1 to PUB-4, PUB-8         |
| `publish <content-dir> --operator <id> [--source-ref <sha>]`     | command | PUB-2 to PUB-6, PUB-8, PUB-10 |
| `archive <key> --operator <id>`, `restore <key> --operator <id>` | command | PUB-7, PUB-8, PUB-10          |

### Errors

What an operator does after each line is in the [README](README.md). Every row ends the command with a status other than zero.

| Error                                                            | Means                                                                              | What changed                                                  | Statements             |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------- |
| A sentence about the argument, or the usage                      | The command line is not one of the commands                                        | Nothing                                                       | PUB-9, PUB-15          |
| `Invalid database configuration: <names>`                        | Settings of the database are missing or wrong                                      | Nothing                                                       | PUB-10                 |
| `<code>: <text>`, or the text alone                              | The folder is refused                                                              | Nothing                                                       | PUB-2 to PUB-4, PUB-12 |
| `<key> refused:<code>`                                           | Storyteller refuses this release or this change                                    | Nothing of the profile; skill versions stored before can stay | PUB-5, PUB-7           |
| `<key> not-published …`, `<key> not-changed …`                   | It is certain that nothing was committed                                           | Nothing of the profile; skill versions stored before can stay | PUB-5, PUB-7           |
| `<key> unknown …`                                                | Nobody knows whether it was committed; for a release, reading it did not settle it | Unknown                                                       | PUB-6, PUB-7           |
| `<key> unexpected-error …`, or with the command instead of a key | An error that Storyteller does not name                                            | Unknown                                                       | PUB-5, PUB-11          |

### Configuration

| Setting                                                                                                                          | Required                     | Checked by           | Statements |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | -------------------- | ---------- |
| The settings that [`readDatabaseConfig`](../../packages/foundation/db/REQUIREMENTS.md#configuration) reads, `DATABASE_URL` first | For all commands but `check` | `readDatabaseConfig` | PUB-10     |

## Required behavior

### Checking a folder

- **PUB-1** `check` judges the folder as `publish` does, without a database, prints one JSON line for each profile (`key`, `sourceSequence`, `manifestDigest`) and exits zero. (for PUB-P2)
- **PUB-2** If the folder has no profile, or a manifest, a body or a skill is malformed, too large, missing or not what its manifest declares, the whole folder is refused before a setting of the database is read, and nothing is published.
  A folder without `skills` is valid when no manifest names a skill. (for PUB-P1)
- **PUB-12** Whatever the reason, the refusal of a folder begins with one code. (not built)
  Without it, a missing file or a wrong field prints only the text of an error from below. (for PUB-P3)
- **PUB-4** A body is published as exactly its bytes, a leading byte order mark included; one that is blank, holds a NUL byte or is not valid UTF-8 is refused. (for PUB-P1)
- **PUB-3** Of a profile, only regular files inside its own folder are read: a symbolic link and a path that leaves the folder are refused.
  Without it, a link could bring in a manifest that is not in the commit. (for PUB-P1)
- **PUB-13** The files of a skill are read under the same rule (PUB-3). (not built) (no reason found)
- **PUB-14** If a file of a profile is replaced or changes its size while it is read, it is refused. (no reason found)

### Publishing

- **PUB-5** `publish` publishes every profile of an accepted folder, in the order of the folder names, and prints the line of each as soon as it settles: `published`, `replayed` (it was there already), `refused`, `not-published`, `unknown` or `unexpected-error`.
  The failure of one never stops the next. (for PUB-P3)
- **PUB-6** When nobody knows whether a publication arrived, the release with that key and number (`sourceSequence`) is read once: one with the same content, by its digest, counts as `replayed`, and anything else stays unknown.
  The same run never publishes it again. (for PUB-P3)

### Taking out of use

- **PUB-7** `archive <key>` and `restore <key>` take one built-in out of use and bring it back, and print whether that changed anything and which operator was named.
  An outcome that nobody knows is printed as unknown, and the change is not sent again. (for PUB-P3, PUB-P4)

### The command

- **PUB-8** The command exits zero only if every Storyteller that it was asked about is now as asked: accepted, published or there already, out of use or back in use.
  Without it, a script such as the local development start would go on without a Storyteller. (for PUB-P3)
- **PUB-9** An unknown command or argument, a missing or too long `--operator`, an empty or too long `--source-ref` and a malformed key are refused with the reason, before anything is read or connected. (for PUB-P2)
- **PUB-10** If a setting of the database is invalid, the command prints its name, never its value, and changes nothing. (for PUB-P5)
- **PUB-15** The refusal of an argument or a folder names what is wrong and never repeats a value that was typed. (not built)
  Without it, a database address typed in the wrong place is printed with its password. (for PUB-P5)

## Services

Two services ([what this section is](../../.agents/rules/service-structure.md#the-service-list)). PUB-1, PUB-8 to PUB-11 and PUB-15 hold for the command as a whole.

| Service              | Responsible for                                                                                                     | Statements                       | May call                   | Not its job                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------- | ------------------------------------------------ |
| `ReleaseTreeService` | Reads the content folder and proves that every profile and skill matches its manifest                               | PUB-2 to PUB-4, PUB-12 to PUB-14 | `SkillService` (of Agents) | A database                                       |
| `PublicationService` | Publishes, archives or restores a built-in, and reads a release back when the outcome of its publication is unknown | PUB-5 to PUB-7                   | `ReleaseTreeService`       | What a release contains (Storyteller's services) |

## Files

Paths are relative to `src/` ([what this section is](../../.agents/rules/service-structure.md#the-file-list)).

| Folder          | Holds                                              | May import from |
| --------------- | -------------------------------------------------- | --------------- |
| `./`            | The command's entry, its arguments and its wiring  | every folder    |
| `release-tree/` | Reading and judging the content folder             | none            |
| `publication/`  | Changing the database, and how an outcome is named | `release-tree/` |

| File                                   | Its job                                                                                                                                          | Must not hold                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `cli.ts`                               | The process entry: hands the arguments to one service method, prints its lines and sets the exit status                                          | A check of an argument (`command-line.rules.ts`)             |
| `command-line.rules.ts`                | The four commands, their arguments and bounds, and the usage text (PUB-9, PUB-15)                                                                | Running one (`cli.ts`)                                       |
| `publish.module.ts`                    | Creates the two services; the database is opened only when a method needs it                                                                     | The order of a publication (`publication/`)                  |
| `release-tree/release-tree.service.ts` | `ReleaseTreeService`: lists the profile folders, prepares the skills, and reads and validates each profile                                       | Opening a file (`release-tree/source-file.client.ts`)        |
| `release-tree/release-tree.rules.ts`   | Whether a manifest, a body and a skill match what is declared (PUB-2, PUB-4)                                                                     | Reading them (`release-tree/source-file.client.ts`)          |
| `release-tree/release-tree.types.ts`   | A validated profile                                                                                                                              | A database outcome (`publication/outcome.mapper.ts`)         |
| `release-tree/release-tree.errors.ts`  | `ReleaseValidationError` with its code                                                                                                           | A publication's failure (`publication/outcome.mapper.ts`)    |
| `release-tree/source-file.client.ts`   | Lists contained folders and reads contained, bounded, regular files (PUB-3, PUB-14)                                                              | What the bytes mean (`release-tree/release-tree.rules.ts`)   |
| `publication/publication.service.ts`   | `PublicationService`: opens the database once, publishes each profile, reads back an unknown outcome, sets an archive state, closes the database | The words of a line (`publication/outcome.mapper.ts`)        |
| `publication/outcome.mapper.ts`        | Each outcome as its one printed line and whether it settled                                                                                      | Deciding to read back (`publication/publication.service.ts`) |

## Owned data

None: the command stores nothing itself; [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md#owned-data) keeps every release and profile.

## Invariants

- **PUB-11** No printed line carries a message of the database, a parameter of a query or the address of the database, except a typed value that is repeated (PUB-15): at most the error code of the database (SQLSTATE).
  Only refusals of an argument, of a setting and of the folder are printed as text. (for PUB-P5)

## Bounds

| Policy value               | Value                                                                                                                          | Serves |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------ |
| `MAX_MANIFEST_BYTES`       | 64 KiB of a manifest, in [`release-tree.service.ts`](src/release-tree/release-tree.service.ts)                                 | PUB-2  |
| `PROFILE_LIMITS.bodyBytes` | The largest body, from [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md#bounds)                                 | PUB-2  |
| The longest `--operator`   | 248 characters, so that `builtin:<operator>` fits a revision's author, in [`command-line.rules.ts`](src/command-line.rules.ts) | PUB-9  |
| The longest `--source-ref` | 256 characters, in [`command-line.rules.ts`](src/command-line.rules.ts)                                                        | PUB-9  |

## Best effort

None: each key gets its line, or the command ends with an error.

## Concerns

| Concern                   | Answer                                                                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: whoever holds the credential of the database may do this; `--operator` is a statement and grants nothing.                                           |
| Untrusted input           | PUB-2 to PUB-4, PUB-9, PUB-12 to PUB-14                                                                                                                   |
| Secrets and personal data | PUB-10, PUB-11, PUB-15                                                                                                                                    |
| Concurrent calls          | None: two runs meet in the database, where [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md) (STL-23) keeps one release for each sequence. |
| Repetition and retry      | PUB-6, PUB-7; the same folder published again is printed as replayed ([STL-23](../../packages/domain/storyteller/REQUIREMENTS.md))                        |
| A dependency fails        | PUB-5 to PUB-8, PUB-11                                                                                                                                    |
| Atomicity                 | PUB-2: the folder is judged as a whole; each profile is then published by itself (PUB-5).                                                                 |
| Retention and erasure     | None: nothing is stored here.                                                                                                                             |
| Telemetry                 | None: the command prints its lines for the operator who runs it, and reports nothing elsewhere.                                                           |
| Paid or external calls    | None: only the database is called.                                                                                                                        |

## Not required

- Publishing all profiles of a folder together or not at all: each is a release of its own.
- Keeping the record of a release, its operator and its source: [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md) (STL-69).
- Writing or changing a manifest: whoever edits a text records its new length and digest.
- The profiles that people make themselves: [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md).

## Open questions

### Defects to fix

- **PUB-12:** without a body, a manifest or the folder `profiles`, the line is the text of the file system, and for a field that is not known it is a list of the validator (`src/release-tree/release-tree.service.ts`, `release-tree.rules.ts`).
- **PUB-15:** an argument that the command does not know, and a key that has not the form of one, are printed as they were typed (`src/command-line.rules.ts`), and so is a folder that is not there (`src/release-tree/source-file.client.ts`).
- A released environment has no built-in Storyteller to choose (STL-P4): no image carries this command or `content/storyteller`, and nothing runs it there ([known gaps of the chart](../../infra/kubernetes/charts/storyhand/README.md#known-gaps); [the ready-made prompts](../../packages/domain/content-packages/REQUIREMENTS.md#defects-to-fix) wait for the same).
- Who took a Storyteller out of use, and why, is not recorded: [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md), STL-90.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** what goes wrong when a skill is read through a symbolic link, or a file changes while it is read? A skill or a body that differs from its recorded digest is refused anyway (PUB-2), a half-read manifest is not valid JSON, and the operator gives a folder that stays as it is. Recommended: keep PUB-14 as an ordinary precaution, and give up PUB-13. Decides: the tech lead. Waits: PUB-13, PUB-14.
- **Needs clarification:** how does an operator see whether a built-in is out of use? No command shows it. Sending the same command again is harmless and says it: `changed=false` means that it was so already. Recommended: leave it so. Decides: the tech lead. Waits: nothing here.
