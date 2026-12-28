# packages/web/story-workbench requirements

- **ID prefix:** `SWB`
- **Kind:** web package
- **Owns:** the developer's view of what the Storyteller did for a story in a development deployment, as a full screen or as panels around the player screen: what it shows, how it stays true and current, and what it removes when access ends.
- **Does not own:** who may inspect, what is disclosed, the record of each look and the event stream ([Story Play](../../domain/story-play/REQUIREMENTS.md#development-inspection)), whether the workbench exists in a build ([Web](../../../apps/web/REQUIREMENTS.md), WEB-19, WEB-20), the player screens it surrounds ([story-play-web](../story-play/REQUIREMENTS.md), [stories-web](../stories/REQUIREMENTS.md)), the session a page belongs to ([authn-web](../authn/REQUIREMENTS.md)), opening a stream again ([web-http](../http/REQUIREMENTS.md)).

## Purpose

Let a designated developer see what the Storyteller did in each attempt to write a story while playing it, without the view ever changing the story or showing more than the inspection API discloses.
Consumers: `@offscreen/web` (the development workbench page and its development story host).

## Promises

- **SWB-P1** **Looking changes nothing.** A developer who looks at a story can neither start nor continue, stop, publish or pay for anything from here.
  For: [developer access gives no other authority](../../../docs/system/identity-and-access.md#operator-and-developer-access).
- **SWB-P2** **The player's screen stays as it is.** The panels stand around the screen that a player sees, and neither change it nor start it anew. If the panels break, that screen goes on.
  For: [Web](../../../apps/web/REQUIREMENTS.md) (WEB-21).
- **SWB-P3** **Only for those who may look, and only while they may.** Without a clear yes from the server there is nothing to see. When the server refuses a look, or another person or story comes, everything shown goes at once. Nothing of a story is kept in the browser's storage.
  For: [operator and developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access), [authentication](../../../docs/system/identity-and-access.md#authentication), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-62).
- **SWB-P4** **What is shown is true.** A failure is as visible as a success. What is missing, withheld or unreadable is called that, never shown as zero or as nothing. Text that is still being written is marked as provisional. The cost of an attempt that still runs is not yet marked as unfinished.
  For: [honest observations](../../../docs/system/observability-and-operability.md#invariants).
- **SWB-P5** **A developer can see why a story turned out as it did.** For any attempt they see what the model was given and what it answered, the tools it used, what it wrote and published, and what it cost. An attempt they pick stays picked, also after a reload. Amounts of text, times and what the attempt began from are not shown yet.
  For: [a developer needs to see everything the Storyteller does](../../../docs/product/foundations/stakeholders.md), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-140).
- **SWB-P6** **It keeps up by itself.** While a story is being written, an open panel follows it without a reload, also when the live connection is lost for a while.
  For: [live changes](../../../.agents/rules/web-data.md#live-changes), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-148).
- **SWB-P7** **Usable without a mouse and in a narrow window.** The panels work by keyboard, tell a screen reader what changes, and fit a narrow window. Around a player's screen, the order of the headings is not right yet.
  For: [accessibility of our screens](../../../.agents/rules/web-interface.md#accessibility).
- **SWB-P8** **The record of looks stays true.** The server records every look at a story. So the workbench reads nothing of it while its panels are closed, and does not ask again only because somebody comes back to the window.
  For: [sensitive reads are audited](../../../docs/system/observability-and-operability.md#telemetry), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-141).
- **SWB-P9** **A page only gives it a place.** The page around the workbench asks one question first, whether it exists for this person, and decides nothing else about what is shown.
  For: [Web](../../../apps/web/REQUIREMENTS.md) (WEB-1, WEB-62).

## Interface

The package exports TypeScript source through its export map; consumers import only these entries.

### Offers

| Name                                                                       | Kind      | Statements                                                               |
| -------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------ |
| `WorkbenchScreen`, the full workbench of one story                         | screen    | [Required behavior](#required-behavior) without SWB-4, SWB-31 and SWB-41 |
| `EmbeddedWorkbench`, the panels around a player screen                     | component | [Required behavior](#required-behavior), SWB-22                          |
| `./server`: `loadCanInspect`, whether the workbench exists for this person | function  | SWB-1                                                                    |

### Errors

| Error                                     | Means                                                           | What changed | Statements |
| ----------------------------------------- | --------------------------------------------------------------- | ------------ | ---------- |
| `ApiError` from `loadCanInspect`          | The check failed: it is not known whether inspection is allowed | Nothing      | SWB-1      |
| Next's "not found" from `WorkbenchScreen` | A read answered not found                                       | Nothing      | SWB-2      |

Every other failure is shown by the panels themselves (SWB-16, SWB-31).

### Configuration

None: the package reads no setting; the API's address arrives with the call of `loadCanInspect`.

## Required behavior

### Access

Constrained by [development and release separation](../../../docs/system/security-boundaries.md#development-and-release-separation) and [operator and developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access).

- **SWB-1** The server capability check answers that the workbench exists only when the API answers `200` with a body that the capability schema accepts and that grants inspection.
  It answers absent for `404` and for a body that does not grant it; any other status, a deadline or a malformed body is an error, never a grant. (for SWB-P3)
- **SWB-2** When any inspection read answers not found, every panel and everything read under that access disappear at once.
  The full screen answers not found, and the embedded panels leave the player screen unchanged. (for SWB-P2, SWB-P3)
- **SWB-3** The workbench sends only reads and the event-stream connection: it never starts, retries, publishes, spends or cancels anything. (for SWB-P1)

### Around a player screen

- **SWB-4** Embedded panels never remount or change the player screen that they surround. (for SWB-P2)
- **SWB-31** If the panels break, the player screen stays in place, a notice stands below it, and the defect is reported to the browser once. (for SWB-P2)

### Which attempt is shown

- **SWB-5** When the owner or the story changes, nothing read for the previous one stays on screen, and an answer for an earlier selection is never shown. (for SWB-P3, SWB-P4)
- **SWB-6** A picked attempt stays selected while updates arrive; without a pick, the view follows the latest attempt. (for SWB-P5, SWB-P6)
- **SWB-21** The selected attempt lives in the address, survives a reload and is a browser history entry. (for SWB-P5)

### Staying current

Constrained by [authorization](../../../docs/system/identity-and-access.md#authorization) (a push channel is not authentication) and Story Play's [best effort](../../domain/story-play/REQUIREMENTS.md#best-effort).

- **SWB-7** Stream events are accepted only after the stream confirms this owner and this story.
  Any other first event closes it for good, and the reads of SWB-9 go on. (for SWB-P3, SWB-P6)
- **SWB-8** A stream that fails or stays silent past the [silence limit](#bounds) counts as lost: the evidence shown is hidden until an authorized read succeeds again. (for SWB-P3, SWB-P4)
- **SWB-9** Without a live stream, the evidence is refreshed by authorized reads at [bounded, backing-off intervals](#bounds), and a refresh reads again the rows that changed in place. (for SWB-P6)
- **SWB-28** A stream that the server refused, or answered with anything but a stream, is opened again as [WH-30, WH-35 and WH-36](../http/REQUIREMENTS.md#an-event-stream) say, after the evidence was read again.
  It stays closed once that read is refused as SWB-2 or SWB-27 say, and once the panels close. (for SWB-P3, SWB-P6)

### Live preview

- **SWB-10** While the attempt shown is still running, the stream is opened with it, so that it carries that attempt's live preview.
  It is opened anew when that attempt changes, without hiding the evidence. (for SWB-P6)
- **SWB-36** The preview is labelled provisional and never shown as a result; a preview of another attempt is ignored. (for SWB-P4)
- **SWB-30** After a gap in its numbers the preview shows as interrupted for that model step.
  Numbers that begin again with another step or another try are no gap ([SP-149](../../domain/story-play/REQUIREMENTS.md#development-inspection)).
  Without the second, every new step would show as an interruption. (for SWB-P4)
- **SWB-37** A new try replaces the earlier text of its step, and a text without the first piece of its step says that earlier text is missing. (for SWB-P4)
- **SWB-38** One status that stays on the page says what the preview lacks, so that a change is announced.
  It says that there is none yet only while a stream that carries previews is confirmed.
  It says unavailable without such a stream, for an attempt that is not running, and where the API answers that it carries none. (for SWB-P4, SWB-P7)

### What an attempt shows

Constrained by [honest observations](../../../docs/system/observability-and-operability.md#invariants).

- **SWB-32** The view shows of the chosen attempt its model calls with their inputs and outputs, its tool calls, its expense and the documents it published.
  Of its step it shows the configuration recorded when the step was created (SP-146), the workspace files with their differences, and the Library changes of the passage. (for SWB-P5)
- **SWB-11** Each attempt shows its status, and a failed attempt its code, as visibly as a successful one. (for SWB-P4)
- **SWB-12** Missing, not recorded, corrupt, truncated, partial and not applicable facts are each named as such, never shown as zero or as an empty list. (for SWB-P4)
- **SWB-13** Amounts are exact, without floating-point rounding, and scripted amounts are labelled as synthetic. (for SWB-P4)
- **SWB-35** While an attempt runs, its expense is named as what is booked so far, not as its cost. (not built)
  Without it, an attempt whose calls are not booked yet seems to cost nothing. (for SWB-P4)
- **SWB-14** Evidence text is shown as literal text in its own direction, never interpreted as markup ([trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries)).
  Without it, a story could put its own controls or links into the workbench. (for SWB-P1, SWB-P4)
- **SWB-15** Evidence that the API withholds, such as the bodies and differences of Library documents, is shown as unavailable with its reason, never as empty. (for SWB-P4)
- **SWB-26** The recorded configuration says beside the profile that the story has its own storyteller prompt, when it has one ([SP-146](../../domain/story-play/REQUIREMENTS.md#development-inspection)), and never shows the text. (for SWB-P5)
- **SWB-29** The view shows what the chosen attempt consumed: input and output token counts, measured or named as partial or unknown, the amounts reserved, and the allowance at its admission. (not built) (for SWB-P5)
- **SWB-33** The view shows what the chosen attempt was given: the configured skills, the pinned references, and the story context it started from, meaning the passage before it and the chosen option. (not built) (for SWB-P5)
- **SWB-34** The view shows how the chosen attempt went: when each step and tool call was created, sent and ended; child steps with the tool call they belong to; each tool's version and receipt; the state of each dispatch to a provider; and the edition, provenance and document roles of its publication. (not built) (for SWB-P5)

### States and layout

Constrained by [accessibility](../../../.agents/rules/web-interface.md#accessibility) and [loading, empty, failure](../../../.agents/rules/web-interface.md#loading-empty-failure).

- **SWB-16** Each panel shows distinctly that it is loading (announced politely), that a read failed (an alert with a retry), that there is nothing (a message), and what was read. (for SWB-P4, SWB-P7)
- **SWB-39** A failed read hides the earlier rows, except when only a further page of Library changes failed: then they stay.
  Without the first, evidence would stay while nobody knows whether the developer may still look. (for SWB-P3)
- **SWB-40** The button that reads more Library changes shows that it is busy, takes no second press and keeps the focus, as "Try again" does.
  When the last page removes it, the focus goes to the heading of the Library changes. (for SWB-P7)
- **SWB-17** The side panels can be opened, closed and resized by keyboard as window splitters, around a center that keeps its position. (for SWB-P2, SWB-P7)
- **SWB-18** At narrow widths one side panel shows at a time and the page scrolls normally. (for SWB-P7)
- **SWB-19** The full workbench keeps one heading outline. (for SWB-P7)
- **SWB-41** Around a player screen, the heading of that screen comes before the headings of the panels. (not built) (for SWB-P7)
- **SWB-42** When a refused read removes a panel that held the focus, the focus moves to the main content. (for SWB-P7)
- **SWB-20** Its controls, links, page frame, title, loading and read failures are the design system's.
  Without it, they could miss the keyboard operation and the visible focus that the [design system](../design-system/REQUIREMENTS.md) provides. (for SWB-P7)

### Public surface

- **SWB-24** `@offscreen/story-workbench-web` exports at runtime exactly `EmbeddedWorkbench` and `WorkbenchScreen`, and `@offscreen/story-workbench-web/server` exactly `loadCanInspect`.
  Without it, a page could build logic of its own on a part of the inside. (for SWB-P9)

## Services

None: a web package is made of screens, components, hooks and plain modules, and has no service class.

## Files

Story Workbench is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                                                  | May import from           |
| ------------- | -------------------------------------------------------------------------------------- | ------------------------- |
| `screens/`    | What the workbench page mounts                                                         | `components/`             |
| `components/` | The part the story host mounts, the layout, the panels and the session that fills them | `hooks/`, `./`            |
| `hooks/`      | The stateful behaviors: the reads, the stream and the selection                        | `./`                      |
| `server/`     | The server-only capability check a route asks first                                    | none                      |
| `./`          | The public entry, the requests and the plain modules                                   | `screens/`, `components/` |

| File                                | Its job                                                                                                                                                                        | Must not hold                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `index.ts`                          | The root entry: exports exactly `EmbeddedWorkbench` and `WorkbenchScreen` (SWB-24).                                                                                            | Anything but exports                                                            |
| `attempts.ts`                       | A story's attempts in order, which one is shown for a pick (SWB-6), and whether one is settled.                                                                                | How an attempt is shown (`components/steps-panel.tsx`)                          |
| `frames.ts`                         | What a stream message is, whether it confirms this owner and story (SWB-7), and how preview pieces join, break or are replaced (SWB-30, SWB-36, SWB-37).                       | The connection, its timer or what a loss drops (`hooks/use-dev-events.ts`)      |
| `panels.ts`                         | The side panels' names and titles, what a saved choice means (SWB-22), and what shows and what a toggle does on a narrow screen (SWB-18).                                      | Reading or writing storage (`hooks/use-panel-choice.ts`)                        |
| `poll-interval.ts`                  | How long until the next read without a live stream (SWB-9).                                                                                                                    | Whether to poll at all (`hooks/use-inspection-evidence.ts`)                     |
| `queries.ts`                        | The inspection read options and cache keys (SWB-5, SWB-23, SWB-43).                                                                                                            | What a failure means (`refusals.ts`)                                            |
| `refusals.ts`                       | Which failure conceals everything read (SWB-2).                                                                                                                                | What disappears when it does (`components/workbench-shell.tsx`)                 |
| `hooks/use-attempt-pick.ts`         | The picked attempt, kept in the address as history entries (SWB-6, SWB-21).                                                                                                    | Which attempt a pick selects (`attempts.ts`)                                    |
| `hooks/use-concealment.ts`          | Whether this owner and story are concealed, and where focus goes as the panels leave (SWB-2, SWB-42).                                                                          | Which failure conceals (`refusals.ts`)                                          |
| `hooks/use-dev-events.ts`           | The one stream of a story: accepting, silence, loss and recovery, the reads it drops or repeats, and the live preview (SWB-7 to SWB-10, SWB-28, SWB-38).                       | What a frame means (`frames.ts`)                                                |
| `hooks/use-inspection-evidence.ts`  | The one read of the evidence for the open panels, its stream and polling, the shown attempt, and reporting a refused read (SWB-2, SWB-6, SWB-9, SWB-10, SWB-23).               | How evidence looks (`components/files-panel.tsx`, `components/steps-panel.tsx`) |
| `hooks/use-is-narrow.ts`            | Whether the window is too narrow for columns (SWB-18).                                                                                                                         | Which panel then shows (`panels.ts`)                                            |
| `hooks/use-panel-choice.ts`         | Which panels are open now, and the one thing kept in browser storage (SWB-22).                                                                                                 | What the stored text means (`panels.ts`)                                        |
| `components/embedded-workbench.tsx` | The workbench around a player screen, its panels closed until opened (SWB-4).                                                                                                  | The panels and their state (`components/workbench-shell.tsx`)                   |
| `components/evidence-text.tsx`      | One recorded text, literal and in its own direction, or the name of why it is not there (SWB-12, SWB-14).                                                                      | Which text it is (`components/files-panel.tsx`, `components/steps-panel.tsx`)   |
| `components/files-panel.tsx`        | What the documents panel shows: published documents, Library changes with their states, and workspace files (SWB-12, SWB-15, SWB-16, SWB-32, SWB-39, SWB-40).                  | The changes read (`hooks/use-inspection-evidence.ts`)                           |
| `components/inspection-session.tsx` | Puts the two panels into their elements, each with its heading and the states of the steps read (SWB-16, SWB-39), and the picked attempt into them (SWB-6).                    | Any read (`hooks/use-inspection-evidence.ts`)                                   |
| `components/steps-panel.tsx`        | What the agent panel shows: the choice of the attempt, the attempt, its admitted configuration and the live preview (SWB-6, SWB-11 to SWB-13, SWB-26, SWB-32, SWB-36, SWB-38). | Which attempt a pick selects (`attempts.ts`)                                    |
| `components/workbench-layout.tsx`   | The arrangement of the toggles, the side panels' empty elements with their splitters, and the center that keeps its place (SWB-4, SWB-17, SWB-18).                             | Which panels are open (`components/workbench-shell.tsx`)                        |
| `components/workbench-shell.tsx`    | What surrounds a player screen: the open panels, the session that fills them, what concealment does, and the notice for a broken session (SWB-2, SWB-4, SWB-5, SWB-31).        | The evidence read (`hooks/use-inspection-evidence.ts`)                          |
| `screens/workbench-screen.tsx`      | The full workbench: its frame, heading and way back to the story (SWB-19, SWB-20).                                                                                             | The panels and their state (`components/workbench-shell.tsx`)                   |
| `server/capabilities.ts`            | `loadCanInspect`: the server-only capability check and what each answer means (SWB-1).                                                                                         | What a route does with the answer (the host, `apps/web`)                        |
| `server/index.ts`                   | The `server` entry: exports exactly `loadCanInspect` (SWB-24).                                                                                                                 | Anything but exports                                                            |

## Owned data

| Data                                                                                       | Kept until                              | Erased by   | Statements |
| ------------------------------------------------------------------------------------------ | --------------------------------------- | ----------- | ---------- |
| Which panels are open around a player screen, in the browser's storage; nothing of a story | The person clears the browser's storage | The browser | SWB-22     |

## Invariants

- **SWB-22** No evidence is written to browser storage; only which panels are open may persist. (for SWB-P3)
- **SWB-23** Evidence is read only while the story is known and a panel that shows it is open, and nothing read is kept once that panel closes. (for SWB-P3, SWB-P8)
- **SWB-43** A read is sent when a panel opens, when the developer asks, and by the stream and the intervals of SWB-8, SWB-9 and SWB-28.
  It is never retried, nor sent again on focus or when the browser reconnects; offline it fails at once instead of waiting to be sent.
  Every one is recorded as a look ([SP-141](../../domain/story-play/REQUIREMENTS.md#development-inspection)). (for SWB-P8)
- **SWB-27** When an inspection read is refused because the session changed, everything read leaves the screen and the cache at once, together with the rest of the page ([AW-17](../authn/REQUIREMENTS.md)). (for SWB-P3)

## Bounds

| Policy value                                      | Value                                                                                                                                                   | Serves |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `POLL_RUNNING_MS`, `POLL_OTHER_MS`, `POLL_MAX_MS` | 2 s while an attempt runs, 15 s otherwise, doubled for each failure since the last success, at most 30 s, in [`poll-interval.ts`](src/poll-interval.ts) | SWB-9  |
| `SILENCE_LIMIT_MS`                                | 30 s, longer than Story Play's heartbeat, in [`use-dev-events.ts`](src/hooks/use-dev-events.ts)                                                         | SWB-8  |

Every inspection read is an exception to the [session scope's policy](../authn/REQUIREMENTS.md) (AW-20): it is never tried once more by itself and never becomes stale by time (SWB-43), and nothing of it stays cached (SWB-23).

## Best effort

- The live preview: pieces of it may be lost, and the view says so where it can tell (SWB-30, SWB-37, SWB-38). What was recorded of the attempt is read apart from it.

## Concerns

| Concern                   | Answer                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | SWB-1, SWB-2, SWB-7: the API decides on every read who may inspect ([SP-141](../../domain/story-play/REQUIREMENTS.md)).          |
| Untrusted input           | SWB-1, SWB-7, SWB-14                                                                                                             |
| Secrets and personal data | SWB-5, SWB-22, SWB-23, SWB-27                                                                                                    |
| Concurrent calls          | SWB-5, SWB-40                                                                                                                    |
| Repetition and retry      | SWB-9, SWB-28, SWB-43                                                                                                            |
| A dependency fails        | SWB-8, SWB-9, SWB-16, SWB-39                                                                                                     |
| Atomicity                 | None: the package changes nothing (SWB-3).                                                                                       |
| Retention and erasure     | SWB-22, SWB-23                                                                                                                   |
| Telemetry                 | SWB-31: [Web](../../../apps/web/REQUIREMENTS.md) reports the errors of the browser (WEB-51); the package records nothing itself. |
| Paid or external calls    | SWB-3; only the product's own API is called.                                                                                     |

## Not required

- The operators' investigation of a story in release ([investigation](../../../docs/product/experience/operator-investigation.md)): a separate operator surface under grants, not this development workbench.
- Existence in a release build: excluded by the host ([WEB-19, WEB-20](../../../apps/web/REQUIREMENTS.md)).
- Browsing the Library's history as a tree: no workbench consumer asks for it yet.
- Persisting panel sizes.

## Open questions

### Defects to fix

- **Defect:** a running attempt shows the expense that is booked so far as if it were its cost, "0 microusd" until the first call is booked. An unknown is [never shown as zero](../../../docs/system/observability-and-operability.md#invariants). Decides: the tech lead, when. Waits: SWB-P4, SWB-35.
- **Defect:** around a player screen, the heading of the documents panel comes before the heading of that screen, so a screen reader meets the panel first. The panels stand in the page in the order in which they are seen, and the group that arranges them cannot show a later one first. Decides: the tech lead, how. Waits: SWB-P7, SWB-41.

### Questions for the owner

No new question was found.

### For the tech lead to find out

- **Needs clarification:** why may the Library changes stay when a further page of them cannot be read, although any other failed read hides what was shown? A further page that is refused because access ended hides everything (SWB-2, SWB-27), and the attempts are read again all the time. Recommended: let them stay, as in every list. Decides: the tech lead. Waits: SWB-39.
- **Not built yet:** what an attempt consumed, what it was given and how it went in time. Story Play does not disclose these facts to a developer yet ([SP-140 to SP-149](../../domain/story-play/REQUIREMENTS.md#development-inspection)), so it comes first. Decides: the tech lead, when. Waits: SWB-P5, SWB-29, SWB-33, SWB-34.
