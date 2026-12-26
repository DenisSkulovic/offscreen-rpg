# packages/domain/content-packages requirements

- **ID prefix:** `CPK`
- **Kind:** server package
- **Owns:** the starter release: the format of the ready-made Story Prompts that ship with Storyhand, their inventory, and the one check that accepts or refuses all of them.
- **Does not own:** what a ready-made prompt is for ([configuration](../../../docs/product/story/configuration.md#beginning-a-story)), its route and the folder setting ([API](../../../apps/api/REQUIREMENTS.md)), the window that shows it ([Stories Web](../../web/stories/REQUIREMENTS.md)), the text that a person submits ([Stories](../stories/REQUIREMENTS.md)), or collections that people make and share ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)).

## Purpose

Content Packages reads the ready-made Story Prompts, which the product calls [story presets](../../../docs/product/story/configuration.md#beginning-a-story) and the source calls templates, from their folder and checks them before anybody sees them.
Consumers: the API, which reads the release once when it starts and lists it for the New Story form.

## Promises

- **CPK-P1** **Every prompt on offer can begin a story.** A person is offered the ready-made prompts that the makers put on offer, and no others. Each has a title, a summary and a text that can be submitted as it is.
  For: [beginning a story](../../../docs/product/story/configuration.md#beginning-a-story), [story presets on the form](../../../docs/product/experience/story-creation.md#beginning), [Stories Web](../../web/stories/REQUIREMENTS.md) (STW-42).
- **CPK-P2** **What was written is what is offered.** A person reads each prompt word for word as its makers recorded it, and nothing that one reader does changes it for another.
  For: [the prompts are kept](../../../docs/product/experience/story-creation.md#invariants), [Stories Web](../../web/stories/REQUIREMENTS.md) (STW-42).
- **CPK-P3** **All of it, or a refusal.** One wrong prompt refuses the whole set. So a mistake shows in the tests or at the start of the API, and never as a prompt that is missing or damaged for a person. The refusal does not always say yet where the mistake is (CPK-33).
  For: [a boundary that cannot check refuses](../../../docs/system/security-boundaries.md#invariants), [the API](../../../apps/api/REQUIREMENTS.md) (API-59).
- **CPK-P4** **Only words.** A ready-made prompt is a text for the field. It brings no hidden setting and gives nobody a right.
  For: [no creative settings](../../../docs/product/experience/story-creation.md#not-required), [configuration never grants authority](../../../docs/product/story/configuration.md#invariants), [no authority from content](../../../docs/system/security-boundaries.md#invariants).
- **CPK-P5** **Read once, then ready.** The prompts are read once, when Storyhand starts, from their own folder alone and within fixed limits. However many people ask, nothing is read again.
  For: [many people at one template](../../../docs/system/performance-and-capacity.md#design-load), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).

## Interface

### Offers

The one entry is `@offscreen/content-packages`.

| Name                                                                  | Kind     | Statements                              |
| --------------------------------------------------------------------- | -------- | --------------------------------------- |
| `createContentPackageServices`                                        | function | CPK-1                                   |
| `starterReleases.read`                                                | method   | CPK-2, CPK-20 to CPK-24, CPK-29, CPK-33 |
| `listTemplates` of a release                                          | method   | CPK-3, CPK-25                           |
| `getTemplate` of a release                                            | method   | CPK-4, CPK-25                           |
| `StarterReleaseError`                                                 | class    | CPK-20 to CPK-22                        |
| `ContentPackageServices`, `StarterReleaseService`                     | types    | CPK-1                                   |
| `StarterRelease`, `TemplateSummary`, `PreparedTemplate`               | types    | CPK-3, CPK-4, CPK-6                     |
| `StarterPin`                                                          | type     | CPK-25                                  |
| `StarterReleaseErrorCode`                                             | type     | CPK-20 to CPK-22                        |
| `pnpm --filter @offscreen/content-packages verify:history <baseline>` | command  | CPK-10                                  |

The files of a release are described in the [authoring guide](../../../docs/guides/content-package-authoring.md); their exact shapes are [`inventory.schema.ts`](src/starter-release/inventory.schema.ts) and [`template-catalogue.schema.ts`](src/starter-templates/template-catalogue.schema.ts).

### Errors

| Error                                     | Means                                                                 | What changed        | Statements                                                               |
| ----------------------------------------- | --------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------ |
| `release-unrecorded`                      | A template has no inventory entry                                     | Nothing; no release | CPK-20                                                                   |
| `release-mismatch`                        | A template is not what its inventory entry recorded                   | Nothing; no release | CPK-21                                                                   |
| `release-incomplete`                      | A listed inventory entry has no template                              | Nothing; no release | CPK-22                                                                   |
| Any other error of `starterReleases.read` | A file is missing, unreadable or refused, or its content is not valid | Nothing; no release | CPK-7 to CPK-9, CPK-18, CPK-23, CPK-24, CPK-27 to CPK-30, CPK-32, CPK-33 |

### Configuration

None: the package reads no setting; the folder arrives with the call.

## Required behavior

### Reading a release

- **CPK-2** `starterReleases.read(folder)` answers with the release only when every part of the folder's release is acceptable.
  If any part is not, it rejects with an error; nothing is left out, defaulted or repaired. (for CPK-P3)
- **CPK-20** If a template has no inventory entry of its kind, key and version, reading rejects with `release-unrecorded`.
  Without it, a prompt that nobody put on offer would be offered or silently missing. (for CPK-P1, CPK-P3)
- **CPK-21** If the digest computed from a template differs from the one its inventory entry records, reading rejects with `release-mismatch`, and the message names both.
  Without it, a text that was damaged or changed after it was recorded would be offered. (for CPK-P2)
- **CPK-22** If a listed inventory entry has no template of its kind, key and version, reading rejects with `release-incomplete`; an entry that says `listed: false` needs no template and no file, whatever its kind.
  Without it, a prompt that is meant to be on offer would silently be missing. (for CPK-P1, CPK-P3)
- **CPK-23** If the inventory or the catalogue is not UTF-8 JSON of its own format, holds a field that the format does not have, or names a template's file otherwise than `<key>.md`, reading rejects.
  Without it, a misspelt field would be ignored and its mistake never seen. (for CPK-P3)
- **CPK-24** If a kind, key and version stands twice in the inventory, or a key twice in the catalogue, reading rejects.
  Without it, one prompt could be on offer and withdrawn at the same time, or stand in the list twice. (for CPK-P1)
- **CPK-33** If the inventory or the catalogue is refused for what it holds (CPK-8, CPK-23, CPK-24, CPK-27, CPK-30), the error names that file and, for a duplicate, the key that stands twice. (not built)
  Without it, whoever made the mistake has to search for it. (for CPK-P3)

### What a release offers

- **CPK-3** `listTemplates()` answers with the key, title and summary of each template whose inventory entry is listed, in the order of the catalogue, and of no other.
  Without it, a prompt that the makers withdrew with `listed: false` would still be offered. (for CPK-P1)
- **CPK-4** `getTemplate(key)` answers with a listed template and its text, and with nothing for any other key, also that of a withdrawn template. (for CPK-P1)
- **CPK-25** Every listed or answered template also carries its version and its digest. (no reason found)

### A template

- **CPK-6** A template is a key, a version, a title, a summary and a text; a catalogue entry cannot suggest a Storyteller profile or any other setting. (for CPK-P4)
- **CPK-7** If a text is not UTF-8, is blank or contains NUL, reading rejects.
  Without it, a file saved in another encoding would be offered as unreadable text, or an empty one as a prompt. (for CPK-P1)
- **CPK-9** If a text is longer than the direction bound of [Stories](../stories/REQUIREMENTS.md#bounds), which is read from `@offscreen/stories/schemas`, reading rejects.
  Without it, a person could choose a prompt that is then refused when they begin. (for CPK-P1)
- **CPK-8** If a title or a summary is empty, or contains NUL or a lone surrogate code unit, reading rejects.
  Without it, a person would be asked to choose a prompt without a name, or see a broken character in it. (for CPK-P1)

### The history of the inventory

- **CPK-10** A recorded kind, key and version keeps its inventory entry and digest for good, also when withdrawn: a changed template gets a new version and entry.
  `verify:history <baseline>` fails when an entry at that commit is gone or changed its digest, or an inventory is not valid.
  Exit code and Git reading: (inspection) (no reason found)

### Public surface

- **CPK-1** `@offscreen/content-packages` exports at runtime exactly `createContentPackageServices` and `StarterReleaseError`.
  Without it, the API could not read the set, or would come to depend on its insides. (for CPK-P5)

## Services

Content Packages is one service ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)).

| Service                 | Responsible for                                                 | Statements                                               | May call | Not its job      |
| ----------------------- | --------------------------------------------------------------- | -------------------------------------------------------- | -------- | ---------------- |
| `StarterReleaseService` | Reading the starter content and accepting or refusing all of it | CPK-2 to CPK-4, CPK-6 to CPK-9, CPK-20 to CPK-25, CPK-33 | none     | Storing anything |

Whole package: CPK-1, CPK-10, CPK-13, CPK-15, CPK-16, CPK-18, CPK-19, CPK-27 to CPK-30 and CPK-32.

## Files

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder               | Holds                                                                     | May import from                                       |
| -------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------- |
| `./`                 | The public surface and the wiring                                         | every folder                                          |
| `source-files/`      | Bounded reads of a source directory                                       | none                                                  |
| `descriptors/`       | The field shapes every descriptor of a release shares                     | none                                                  |
| `starter-templates/` | The template catalogue and the digest of a template                       | `descriptors/`                                        |
| `starter-release/`   | A release as a whole: its inventory, what it offers and why it is refused | `descriptors/`, `starter-templates/`, `source-files/` |

| File                                             | Its job                                                                           | Must not hold                                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `index.ts`                                       | The package's public surface                                                      | Wiring, which is `content-packages.module.ts`                                            |
| `content-packages.module.ts`                     | Creates the starter release service and its file client                           | Reading steps, which are `starter-release/starter-release.service.ts`                    |
| `source-files/source-file.client.ts`             | Reads one regular file under a root, without following links, within a byte bound | What a release's files are called, which is `starter-release/starter-release.service.ts` |
| `source-files/source-path.rules.ts`              | Which logical paths are acceptable and within the root                            | File system calls, which are `source-files/source-file.client.ts`                        |
| `descriptors/descriptor.schema.ts`               | Key, version and digest shapes                                                    | Whole descriptor shapes, which are the inventory and catalogue schemas                   |
| `descriptors/descriptor.rules.ts`                | The bounded human text a descriptor may hold                                      | Shapes that take no bound, which are `descriptors/descriptor.schema.ts`                  |
| `starter-templates/template-catalogue.schema.ts` | The shape of `templates.json`                                                     | Body checks, which are `starter-templates/template.rules.ts`                             |
| `starter-templates/template.rules.ts`            | A template's body checks, its digest and its prepared value                       | Whether the inventory accepts it, which is `starter-release/inventory.rules.ts`          |
| `starter-release/starter-release.service.ts`     | `StarterReleaseService`: one read of a tree, all or nothing                       | Refusal decisions, which are `starter-release/inventory.rules.ts`                        |
| `starter-release/starter-release.state.ts`       | One read release, frozen, answering its listing and templates                     | Reading files, which is `starter-release/starter-release.service.ts`                     |
| `starter-release/starter-release.types.ts`       | The shapes a release hands its consumer                                           | The prepared template, which is `starter-templates/template.rules.ts`                    |
| `starter-release/starter-release.errors.ts`      | `StarterReleaseError` and its codes                                               | When each is thrown, which is `starter-release/inventory.rules.ts`                       |
| `starter-release/release-document.mapper.ts`     | Descriptor bytes to a JSON value                                                  | Shape validation, which is the schemas                                                   |
| `starter-release/inventory.schema.ts`            | The shape of `releases.json` and its unique identities                            | Matching items to entries, which is `starter-release/inventory.rules.ts`                 |
| `starter-release/inventory-identity.rules.ts`    | The one spelling of an item's `(kind, key, version)`                              | Digest comparison, which is `starter-release/inventory.rules.ts`                         |
| `starter-release/inventory.rules.ts`             | Which read items the inventory accepts and lists                                  | Comparing two inventories, which is `starter-release/history.rules.ts`                   |
| `starter-release/history.rules.ts`               | Whether an inventory keeps every earlier entry and digest                         | Running git, which is `scripts/verify-history.ts`                                        |

## Owned data

None: nothing is stored. The release is a folder of the repository, which the package only reads.

## Invariants

- **CPK-13** The same bytes give the same release in every process, and a template's digest covers, in this order, the format, key, version, title and summary, and the byte length and SHA-256 of the body.
  Without it, a changed title could pass for the recorded one, or a set that one API accepted be refused by the next. (for CPK-P2, CPK-P3)
- **CPK-15** What a release returns stays the same for the life of the process, also when a consumer tries to change it. (for CPK-P2)
- **CPK-16** Nothing in a release grants a permission, a game mechanic, access, time, spending or consent to it, and a template's identity that a client sends proves nothing. (inspection) (for CPK-P4)
- **CPK-18** If a file of a release is not a regular file, reading rejects.
  Without it, the API could wait at its start for a pipe or a device that never ends. (for CPK-P5)
- **CPK-32** If a file is replaced between its check and its opening, or changes its size while it is read, reading rejects. (no reason found)
- **CPK-28** If a file name leads out of the folder, holds a backslash, NUL or an empty, `.` or `..` part, or meets a symbolic link below the folder, reading rejects.
  Without it, a set could pass every test and still depend on a file outside the folder, which is missing where only the folder is shipped. (for CPK-P5)
- **CPK-19** Reading uses nothing but the folder, and a release answers any number of readers from memory: no database, network, provider, cache, clock or stored state. (inspection) (for CPK-P5)

## Bounds

- **CPK-29** **Limit:** at most 64 KiB of the inventory, 64 KiB of the catalogue and 256 KiB of each text are read; a larger file is refused. (for CPK-P5)
- **CPK-30** **Limit:** a catalogue holds at most 64 templates.
  Without it, the list, which the API sends with every text, could grow to hundreds of prompts, each with its text. (for CPK-P5)
- **CPK-27** **Limit:** a key is 1 to 64 of `a-z`, `0-9` and `-`, a version is 1 to 2,147,483,647, a title has at most 160 UTF-16 units and a summary at most 512. (no reason found)

| Policy value                                                      | Value                                                                                | Serves         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------- |
| `maximumStarterDescriptorBytes`, `maximumStarterBodyBytes`        | [`starter-release.service.ts`](src/starter-release/starter-release.service.ts)       | CPK-29         |
| The number of templates, and the lengths of a title and a summary | [`template-catalogue.schema.ts`](src/starter-templates/template-catalogue.schema.ts) | CPK-27, CPK-30 |

## Best effort

None: a release is read whole or refused.

## Concerns

| Concern                   | Answer                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the package knows no user; the API decides who may list the prompts.                                                             |
| Untrusted input           | CPK-2, CPK-23, CPK-29: the folder ships with the product and is trusted, but a mistake in it is refused.                               |
| Secrets and personal data | None: a release holds only the makers' own published words.                                                                            |
| Concurrent calls          | CPK-15, CPK-19                                                                                                                         |
| Repetition and retry      | CPK-13: a second read of the same folder gives the same release.                                                                       |
| A dependency fails        | CPK-2: a folder that cannot be read gives no release.                                                                                  |
| Atomicity                 | CPK-2                                                                                                                                  |
| Retention and erasure     | None: nothing is stored, and a story keeps [the text, not the preset](../../../docs/product/story/configuration.md#beginning-a-story). |
| Telemetry                 | None: the package writes no log and no trace; whoever reads the release reports a refusal.                                             |
| Paid or external calls    | None: only files are read (CPK-19).                                                                                                    |

## Not required

- Collections that people make, share or copy: [Document Collections](../../platform/document-collections/REQUIREMENTS.md).
- Remembering which prompt a story began from, or finding a template by its version and digest: a story keeps [the text, not the preset](../../../docs/product/story/configuration.md#beginning-a-story).
- Checking the text that a person submits: [Stories](../stories/REQUIREMENTS.md).
- Storyteller profiles that ship with the product: [Storyteller](../storyteller/REQUIREMENTS.md).
- The route, the folder setting and what happens while there is no release: [the API](../../../apps/api/REQUIREMENTS.md) (API-4). Bringing the folder into a release environment: [the Storyhand chart](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-20).
- Whether the texts may be published: whoever reviews the content. A release that is accepted is no legal clearance.
- Noticing at run time that an earlier inventory entry was changed or removed: only `verify:history` compares two inventories (CPK-10).
- Protection against somebody who changes the folder on purpose while it is read: the caller gives a trusted folder that stays as it is.
- Reusable worlds and rules families: they stay intended, with their owners ([Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [mechanics](../../../docs/product/story/mechanics.md)).
- Prompts that people offer to others, an editor for the makers, storage in a database, plugins, a cache, or a new release without a restart. A withdrawn prompt disappears when every API has started again, so this is no way to remove something at once.

## Open questions

### Defects to fix

- **Defect:** an error about what the inventory or the catalogue holds gives the position of the mistake but not the file, and for a duplicate not even the key. Target: CPK-33. Decides: the tech lead, how. Waits: CPK-P3, CPK-33.
- **Defect:** when a release is refused, the operator does not learn why: the API logs only that its start failed ([its defects](../../../apps/api/REQUIREMENTS.md#open-questions)). Decides: the tech lead. Waits: CPK-P3 for the operator; the tests of the content do show the error.
- **Defect:** a release environment offers no ready-made prompt yet, because its API runs without the story settings and its image does not carry the folder ([known gaps of the chart](../../../infra/kubernetes/charts/storyhand/README.md#known-gaps)). Decides: the tech lead, when. Waits: CPK-P1 there.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** who needs a template's version, and an inventory that is never rewritten? They let a story say exactly which prompt it began from, but a story keeps the text and no longer records its preset, and nobody was found who uses a version or a digest that is handed out. Nothing runs `verify:history` by itself either. The API does send both, and `catalogueTemplatesSchema` of [Story Play](../story-play/REQUIREMENTS.md) requires them, so leaving them out would change that contract. The digest inside the inventory has its own use (CPK-21). Recommended: name a use, or let an entry simply follow its text. Decides: the tech lead. Waits: CPK-10, CPK-25.
- **Needs clarification:** who needs `StarterReleaseError` and its codes? Nothing outside the package imports it, and the API treats every refusal alike. Recommended: let the record of a failed start carry the code, once the API says why it failed. Decides: the tech lead. Waits: CPK-1, CPK-20 to CPK-22.
- **Needs clarification:** what goes wrong without these two? The shape of a key, the largest version, and the lengths of a title and a summary; and the refusal of a file that is replaced or changes its size, since a half-read text is refused by its digest (CPK-21), a half-read inventory or catalogue is not valid JSON (CPK-23), and the limits hold anyway (CPK-29). Recommended: give the lengths to whoever designs the window, and keep the second as an ordinary precaution. Decides: the tech lead. Waits: CPK-27, CPK-32.
