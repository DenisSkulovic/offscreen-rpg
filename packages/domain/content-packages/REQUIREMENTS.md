# packages/domain/content-packages requirements

- **ID prefix:** `CPK`
- **Kind:** server package
- **Owns:** the starter release: the format of the ready-made Story Prompts that ship with Storyhand, and the one check that accepts or refuses all of them.
- **Does not own:** what a ready-made prompt is for ([configuration](../../../docs/product/story/configuration.md#beginning-a-story)), its route and the folder setting ([API](../../../apps/api/REQUIREMENTS.md)), the window that shows it ([Stories Web](../../web/stories/REQUIREMENTS.md)), the text that a person submits ([Stories](../stories/REQUIREMENTS.md)), or collections that people make and share ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)).

## Purpose

Content Packages reads the ready-made Story Prompts from their folder and checks them before anybody sees them.
The product calls them [starters](../../../docs/product/story/configuration.md#beginning-a-story) and the source still calls them templates.
A starter can also name a Storyteller and hold a prepared setup.
The rename to Story Starters, with *starter* for *template* everywhere, is what is left of part 2 of [#280](https://github.com/DenisSkulovic/offscreen-rpg/issues/280).
Consumers: the API, which reads the release once when it starts and lists it for the New Story form.

## Promises

- **CPK-P1** **Every prompt on offer can begin a story.** A person is offered the ready-made prompts that the makers put on offer, and no others. Each has a title, a summary and a text that can be submitted as it is.
  For: [beginning a story](../../../docs/product/story/configuration.md#beginning-a-story), [starters on the form](../../../docs/product/experience/story-creation.md#beginning), [Stories Web](../../web/stories/REQUIREMENTS.md) (STW-42).
- **CPK-P2** **What was written is what is offered.** A person reads each prompt word for word as its makers recorded it, and nothing that one reader does changes it for another.
  For: [the prompts are kept](../../../docs/product/experience/story-creation.md#invariants), [Stories Web](../../web/stories/REQUIREMENTS.md) (STW-42).
- **CPK-P3** **All of it, or a refusal.** One wrong prompt refuses the whole set. So a mistake shows in the tests or at the start of the API, and never as a prompt that is missing or damaged for a person. The refusal does not always say yet where the mistake is (CPK-33).
  For: [a boundary that cannot check refuses](../../../docs/system/security-boundaries.md#invariants), [the API](../../../apps/api/REQUIREMENTS.md) (API-59).
- **CPK-P4** **Nothing hidden.** A starter brings only what a person can see before choosing it: a prompt, the name of a Storyteller and documents to read. It gives nobody a right.
  For: [no creative settings](../../../docs/product/experience/story-creation.md#not-required), [configuration never grants authority](../../../docs/product/story/configuration.md#invariants), [no authority from content](../../../docs/system/security-boundaries.md#invariants).
- **CPK-P5** **Read once, then ready.** The prompts are read once, when Storyhand starts, from their own folder alone and within fixed limits. However many people ask, nothing is read again.
  For: [many people at one template](../../../docs/system/performance-and-capacity.md#design-load), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).

## Interface

### Offers

The one entry is `@offscreen/content-packages`.

| Name | Kind | Statements |
| --- | --- | --- |
| `createContentPackageServices`, given the check of a prepared setup | function | CPK-1, CPK-36 |
| `starterReleases.read` | method | CPK-2, CPK-23, CPK-24, CPK-29, CPK-33 |
| `listTemplates` of a release | method | CPK-3 |
| `getTemplate` of a release | method | CPK-4 |
| `ContentPackageServices`, `StarterReleaseService` | types | CPK-1 |
| `StarterRelease`, `TemplateSummary`, `PreparedTemplate` | types | CPK-3, CPK-4, CPK-6, CPK-34 |

The files of a release are described in the [authoring guide](../../../docs/guides/content-package-authoring.md); their exact shape is [`template-catalogue.schema.ts`](src/starter-templates/template-catalogue.schema.ts).

### Errors

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| `setup-refused` | A prepared setup did not pass the check that the host gave | Nothing; no release | CPK-36 |
| Any other error of `starterReleases.read` | A file is missing, unreadable or refused, or its content is not valid | Nothing; no release | CPK-7 to CPK-9, CPK-18, CPK-23, CPK-24, CPK-27 to CPK-30, CPK-32, CPK-33 |

### Configuration

None: the package reads no setting; the folder arrives with the call.

## Required behavior

### Reading a release

- **CPK-2** `starterReleases.read(folder)` answers with the release only when every part of the folder's release is acceptable.
  If any part is not, it rejects with an error; nothing is left out, defaulted or repaired. (for CPK-P3)
- **CPK-23** If the catalogue is not UTF-8 JSON of its own format, holds a field that the format does not have, or names a template's file otherwise than `<key>.md`, reading rejects.
  Without it, a misspelt field would be ignored and its mistake never seen. (for CPK-P3)
- **CPK-24** If a key stands twice in the catalogue, reading rejects.
  Without it, one prompt would stand in the list twice. (for CPK-P1)
- **CPK-33** If the catalogue is refused for what it holds (CPK-8, CPK-23, CPK-24, CPK-27, CPK-30), the error names that file and, for a duplicate, the key that stands twice.
  Without it, whoever made the mistake has to search for it. (for CPK-P3)

### What a release offers

- **CPK-3** `listTemplates()` answers with the key, title and summary of each template of the catalogue, in its order, and of no other.
  Without it, a prompt that the makers took out of the catalogue would still be offered. (for CPK-P1)
- **CPK-4** `getTemplate(key)` answers with a template of the catalogue and its text, and with nothing for any other key. (for CPK-P1)

### A template

- **CPK-6** A template is a key, a title, a summary and a text, and what CPK-34 names; a catalogue entry cannot suggest any other setting. (for CPK-P4)
- **CPK-34** A template may name a Storyteller by the key of a built-in, and may hold a setup: documents, each a Library path and a text, and the paths of those at hand.
  Both are answered with it, as they stand.
  Without it, no story could begin from a prepared setup. (for CPK-P1, CPK-P2)
- **CPK-37** Every Storyteller that a starter of `content/starter` names is a built-in of `content/storyteller`.
  Without it, a starter would be offered that nobody can choose. (for CPK-P1)
- **CPK-39** The starter `last-lighthouse` of `content/starter` holds a setup.
  Without it, no starter on offer could begin from a prepared setup. (for CPK-P1)
- **CPK-36** Whoever creates the services hands over a check of a setup, and reading rejects what it reports, naming the starter's file.
  Without it, a setup that no story can begin with would be offered ([SP-447](../story-play/REQUIREMENTS.md#a-prepared-setup)). (for CPK-P1, CPK-P3)
- **CPK-7** If a text is not UTF-8, is blank or contains NUL, reading rejects.
  Without it, a file saved in another encoding would be offered as unreadable text, or an empty one as a prompt. (for CPK-P1)
- **CPK-9** If a text is longer than the direction bound of [Stories](../stories/REQUIREMENTS.md#bounds), which is read from `@offscreen/stories/schemas`, reading rejects.
  Without it, a person could choose a prompt that is then refused when they begin. (for CPK-P1)
- **CPK-8** If a title or a summary is empty, or contains NUL or a lone surrogate code unit, reading rejects.
  Without it, a person would be asked to choose a prompt without a name, or see a broken character in it. (for CPK-P1)

### Public surface

- **CPK-1** `@offscreen/content-packages` exports at runtime exactly `createContentPackageServices`.
  Without it, the API could not read the set, or would come to depend on its insides. (for CPK-P5)

## Services

Content Packages is one service ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)).

| Service | Responsible for | Statements | May call | Not its job |
| --- | --- | --- | --- | --- |
| `StarterReleaseService` | Reading the starter content and accepting or refusing all of it | CPK-2 to CPK-4, CPK-6 to CPK-9, CPK-23, CPK-24, CPK-33, CPK-34, CPK-36 to CPK-39 | none | Storing anything |

Whole package: CPK-1, CPK-13, CPK-15, CPK-16, CPK-18, CPK-19, CPK-27 to CPK-30 and CPK-32.

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list)).

| Folder | Holds | May import from |
| --- | --- | --- |
| `./` | The public surface and the wiring | every folder |
| `source-files/` | Bounded reads of a source directory | none |
| `descriptors/` | The field shapes every descriptor of a release shares | none |
| `starter-templates/` | The template catalogue and the check of a template's text | `descriptors/` |
| `starter-release/` | A release as a whole: reading it and what it offers | `descriptors/`, `starter-templates/`, `source-files/` |

## Owned data

None: nothing is stored. The release is a folder of the repository, which the package only reads.

## Invariants

- **CPK-13** The same bytes give the same release in every process.
  Without it, a set that one API accepted be refused by the next. (for CPK-P2, CPK-P3)
- **CPK-15** What a release returns stays the same for the life of the process, also when a consumer tries to change it. (for CPK-P2)
- **CPK-16** Nothing in a release grants a permission, a game mechanic, access, time, spending or consent to it, and a template's identity that a client sends proves nothing. (inspection) (for CPK-P4)
- **CPK-18** If a file of a release is not a regular file, reading rejects.
  Without it, the API could wait at its start for a pipe or a device that never ends. (for CPK-P5)
- **CPK-32** If a file is replaced between its check and its opening, or changes its size while it is read, reading rejects.
  Without it, a prompt or a document could be offered cut short, or read from outside the folder: the limit of CPK-29 does not see this. (for CPK-P2, CPK-P3)
- **CPK-28** If a file name leads out of the folder, holds a backslash, NUL or an empty, `.` or `..` part, or meets a symbolic link below the folder, reading rejects.
  Without it, a set could pass every test and still depend on a file outside the folder, which is missing where only the folder is shipped. (for CPK-P5)
- **CPK-19** Reading uses nothing but the folder, and a release answers any number of readers from memory: no database, network, provider, cache, clock or stored state. (inspection) (for CPK-P5)

## Bounds

- **CPK-29** **Limit:** at most 64 KiB of the catalogue and 256 KiB of each text are read; a larger file is refused. (for CPK-P5)
- **CPK-30** **Limit:** a catalogue holds at most 64 templates.
  Without it, the list, which the API sends with every text, could grow to hundreds of prompts, each with its text. (for CPK-P5)
- **CPK-38** **Limit:** a setup is read with at most 64 documents, each within the limit of a text (CPK-29), and 1 MiB of them together; a larger one is refused.
  Without it, one starter could make every start of the API, and every look at its documents, unboundedly large. (for CPK-P5)
- **CPK-27** **Limit:** a key is 1 to 64 of `a-z`, `0-9` and `-`, a title has at most 160 UTF-16 units and a summary at most 512.
  Without it, neither an address nor the window could hold them. (for CPK-P1, CPK-P5)

| Policy value | Value | Serves |
| --- | --- | --- |
| `maximumStarterDescriptorBytes`, `maximumStarterBodyBytes` | [`starter-release.service.ts`](src/starter-release/starter-release.service.ts) | CPK-29 |
| `maximumSetupDocuments`, `maximumSetupBytes` | [`starter-release.service.ts`](src/starter-release/starter-release.service.ts) | CPK-38 |
| The number of templates, and the lengths of a title and a summary | [`template-catalogue.schema.ts`](src/starter-templates/template-catalogue.schema.ts) | CPK-27, CPK-30 |

## Best effort

None: a release is read whole or refused.

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | None: the package knows no user; the API decides who may list the prompts. |
| Untrusted input | CPK-2, CPK-23, CPK-29: the folder ships with the product and is trusted, but a mistake in it is refused. |
| Secrets and personal data | None: a release holds only the makers' own published words. |
| Concurrent calls | CPK-15, CPK-19 |
| Repetition and retry | CPK-13: a second read of the same folder gives the same release. |
| A dependency fails | CPK-2: a folder that cannot be read gives no release. |
| Atomicity | CPK-2 |
| Retention and erasure | None: nothing is stored, and a story keeps [its own copies, not which starter](../../../docs/product/story/configuration.md#beginning-a-story). |
| Telemetry | None: the package writes no log and no trace; whoever reads the release reports a refusal. |
| Paid or external calls | None: only files are read (CPK-19). |

## Not required

- Collections that people make, share or copy: [Document Collections](../../platform/document-collections/REQUIREMENTS.md).
- Remembering which starter a story began from, versions of a starter, or a history of what was offered: a story keeps [its own copies](../../../docs/product/story/configuration.md#beginning-a-story).
- Checking the text that a person submits: [Stories](../stories/REQUIREMENTS.md).
- Storyteller profiles that ship with the product: [Storyteller](../storyteller/REQUIREMENTS.md).
- The route, the folder setting and what happens while there is no release: [the API](../../../apps/api/REQUIREMENTS.md) (API-4). Bringing the folder into a release environment: [the Storyhand chart](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) (WL-20).
- Whether the texts may be published: whoever reviews the content. A release that is accepted is no legal clearance.
- Protection against somebody who changes the folder on purpose while it is read: the caller gives a trusted folder that stays as it is.
- Reusable worlds and rules families: they stay intended, with their owners ([Library and Workbench](../../../docs/product/storyteller/library-and-workbench.md), [mechanics](../../../docs/product/story/mechanics.md)).
- Prompts that people offer to others, an editor for the makers, storage in a database, plugins, a cache, or a new release without a restart. A withdrawn prompt disappears when every API has started again, so this is no way to remove something at once.

## Open questions

### Defects to fix

- **Defect:** when a release is refused, the operator does not learn why: the API logs only that its start failed ([its defects](../../../apps/api/REQUIREMENTS.md#open-questions)). Decides: the tech lead. Waits: CPK-P3 for the operator; the tests of the content do show the error.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

Nothing is open.

