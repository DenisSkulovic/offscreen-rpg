# Storyteller publish requirements

Component requirements of `@offscreen/storyteller-publish`, ID prefix `PUB`. **Owns:** the operator's command that checks the built-in storytellers in a content folder and publishes, archives or restores them. **Does not own:** what a release is, its digest and its transaction ([Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md)), and the texts themselves ([`content/storyteller/`](../../content/storyteller)). The commands and the meaning of each printed line are in the [README](README.md).

## Purpose

Bring the reviewed built-in storytellers of a commit into a database, so that every player can choose them. Consumers: an operator, and the local development start.

## Required behavior

**Checking.**

- **PUB-1** `check <content-dir>` validates the whole release tree without a database, prints one JSON line for each profile (`key`, `sourceSequence`, `manifestDigest`) and exits zero.
- **PUB-2** A tree is refused as a whole, with one code and nothing published, if it has no profile folder, or if a manifest, a body or a skill is malformed, differs from what its manifest declares, or is missing. A tree without a skills folder is valid when no manifest names a skill.
- **PUB-3** Only regular files inside the release tree are read: a symbolic link, a path that leaves its folder, and a file replaced or resized while it is read are refused.
- **PUB-4** A profile body is published as its exact reviewed bytes, a leading byte order mark included. A blank body, a NUL byte and invalid UTF-8 are refused.

**Publishing.** The release's identity and its transaction are Storyteller's.

- **PUB-5** `publish <content-dir>` validates the tree as `check` does before it reads a database setting, then publishes every profile in the order of their folder names and prints one line for each as it settles. The failure of one profile never stops the next.
- **PUB-6** When a publication's outcome is unknown, the release with that key, sequence and digest is read once: a match settles it as replayed, and anything else stays unknown. It is never published again by the same run.
- **PUB-7** `archive <key>` and `restore <key>` set one built-in's archive state and print whether it changed. An uncertain outcome is printed as unknown and never repeated.
- **PUB-8** The command exits zero only if every key it was asked about settled as intended.

**Arguments.**

- **PUB-9** An unknown command or argument, a missing or oversized `--operator`, an oversized or empty `--source-ref` and a malformed key are refused, with the reason printed, before anything is read or connected.
- **PUB-10** An invalid database setting is refused by its name, never its value.

## Services

Two services ([what this section is](../../.agents/rules/service-structure.md#the-service-list)), approved by the owner on 2026-12-23. PUB-1 and PUB-8 to PUB-10 hold for the command as a whole.

| Service              | Responsible for                                                                                                     | Statements     | May call             | Not its job                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------- | -------------------- | ------------------------------------------------ |
| `ReleaseTreeService` | Reads the content folder and proves that every profile and skill matches its manifest                               | PUB-2 to PUB-4 | none                 | A database                                       |
| `PublicationService` | Publishes, archives or restores a built-in, and reads a release back when the outcome of its publication is unknown | PUB-5 to PUB-7 | `ReleaseTreeService` | What a release contains (Storyteller's services) |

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
| `command-line.rules.ts`                | The four commands, their arguments and bounds, and the usage text (PUB-9)                                                                        | Running one (`cli.ts`)                                       |
| `publish.module.ts`                    | Creates the two services; the database is opened only when a method needs it                                                                     | The order of a publication (`publication/`)                  |
| `release-tree/release-tree.service.ts` | `ReleaseTreeService`: lists the profile folders, prepares the skills, and reads and validates each profile                                       | Opening a file (`release-tree/source-file.client.ts`)        |
| `release-tree/release-tree.rules.ts`   | Whether a manifest, a body and a skill match what is declared (PUB-2, PUB-4)                                                                     | Reading them (`release-tree/source-file.client.ts`)          |
| `release-tree/release-tree.types.ts`   | A validated profile                                                                                                                              | A database outcome (`publication/outcome.mapper.ts`)         |
| `release-tree/release-tree.errors.ts`  | `ReleaseValidationError` with its code                                                                                                           | A publication's failure (`publication/outcome.mapper.ts`)    |
| `release-tree/source-file.client.ts`   | Lists contained folders and reads contained, bounded, regular files (PUB-3)                                                                      | What the bytes mean (`release-tree/release-tree.rules.ts`)   |
| `publication/publication.service.ts`   | `PublicationService`: opens the database once, publishes each profile, reads back an unknown outcome, sets an archive state, closes the database | The words of a line (`publication/outcome.mapper.ts`)        |
| `publication/outcome.mapper.ts`        | Each outcome as its one printed line and whether it settled                                                                                      | Deciding to read back (`publication/publication.service.ts`) |

## Invariants

- **PUB-11** A line never carries a database message, a query parameter or a connection string: at most the SQLSTATE. Only the texts of argument, setting and release-tree refusals are printed.

## Bounds

- **Policy:** a manifest is at most 64 KiB: `MAX_MANIFEST_BYTES` in [`release-tree.service.ts`](src/release-tree/release-tree.service.ts). An operator label is at most 248 characters, so that `builtin:<operator>` fits the 256 of a revision's author, and a source reference at most 256: [`command-line.rules.ts`](src/command-line.rules.ts).

## Not required

- Recording who published: `--operator` is attribution printed with the outcome and stored as the revision's author; the database credential is the authority.
- Custom profiles of players: [Storyteller](../../packages/domain/storyteller/REQUIREMENTS.md).
