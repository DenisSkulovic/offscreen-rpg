# Story Workbench requirements

Component requirements of `@offscreen/story-workbench-web`, ID prefix `SWB`. **Owns:** the developer's view of a story's execution evidence in a development deployment, as a full screen or as panels around the player screen: what it shows of the evidence, how it stays honest and current, and what it removes when access ends. **Does not own:** who may inspect, what is disclosed, audit and the event stream ([Story Play development inspection](../../domain/story-play/REQUIREMENTS.md#development-inspection), [operator and developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access)); whether the workbench exists in a build ([WEB-19 to WEB-21](../../../apps/web/REQUIREMENTS.md)); the player screens it surrounds ([story-play-web](../story-play/REQUIREMENTS.md), [stories-web](../stories/REQUIREMENTS.md)); the session fence ([AW-15 to AW-21](../authn/REQUIREMENTS.md)). The files are listed under [Files](#files); development notes are in the [README](README.md).

## Purpose

Let a designated developer see what the Storyteller did for each attempt of a story (steps, tool effects, publication changes, context, expense and live preview) while playing it, without the view ever changing the story or showing more than the inspection API discloses. Consumers: the development workbench page and the development story host of `apps/web`.

## Required behavior

**Access.** Constrained by [development and release separation](../../../docs/system/security-boundaries.md#development-and-release-separation) and [operator and developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access).

- **SWB-1** The server capability check answers that the workbench exists only when the API answers `200` with a body the capability schema accepts and that grants inspection; it answers absent for `404`; any other status, a deadline or a malformed body is an error, never a grant.
- **SWB-2** When any inspection read answers not found, every panel and everything read under that access disappear at once; the full screen answers not found, and the embedded panels leave the player screen unchanged.
- **SWB-3** The workbench sends only reads and the event-stream connection: it never starts, retries, publishes, spends or cancels anything.

**Embedding.** Constrained by [WEB-21](../../../apps/web/REQUIREMENTS.md).

- **SWB-4** Embedded panels never remount or change the player screen they surround, and read nothing while every panel is closed or the story is not yet known. A defect in the panels leaves the player screen in place: a notice stands below it, and the defect is reported to the browser once.
- **SWB-5** When the owner or the story changes, nothing read for the previous one stays on screen, and an answer for an earlier selection is never shown.
- **SWB-6** A picked attempt stays selected while updates arrive; without a pick, the view follows the latest attempt.

**Currency.** Constrained by [authorization](../../../docs/system/identity-and-access.md#authorization) (a push channel is not authentication) and Story Play's [best effort](../../domain/story-play/REQUIREMENTS.md#best-effort) for hints and preview.

- **SWB-7** Stream events are accepted only after the stream confirms this owner and this story; any other first event closes it for good, and the reads of SWB-9 go on.
- **SWB-8** A stream that fails or stays silent past the silence policy counts as lost: the evidence shown is hidden until an authorized read succeeds again.
- **SWB-9** Without a live stream, the evidence is refreshed by authorized reads at bounded, backing-off intervals, and a refresh re-reads rows that changed in place.
- **SWB-28** A stream the server refused, or answered with anything but a stream, is opened again as [WH-30](../http/REQUIREMENTS.md) says, after the evidence was read again. It stays closed once that read is refused as SWB-2 or SWB-27 say, and once the panels close.
- **SWB-10** While the attempt shown is still running, the stream is opened with it, so that it carries that attempt's live preview, and opened anew when that attempt changes, without hiding the evidence. The preview is labelled provisional and never shown as a result; a preview of another attempt is ignored; after a gap in its sequence it shows as interrupted for that step; a text whose first piece is not the attempt's first says that earlier text is missing. It says that there is none yet only while a stream that carries previews is confirmed, and that it is unavailable otherwise: without such a stream, for an attempt that is not running, and where the API answers that it carries none. One status that stays on the page says which of these holds, so a change is announced. (unverified: no journey runs the workbench in the running application)
- **SWB-30** A gap in the live preview is judged within one model step: numbers that begin again with another step, or with a new try of a step, are no gap, and a text whose first piece is not the first of its step says that earlier text is missing ([SP-251](../../domain/story-play/REQUIREMENTS.md#development-inspection)). (not built)
  Without it, every new step would show as an interruption.

**Honest evidence.** Constrained by [honest observations](../../../docs/system/observability-and-operability.md#invariants).

- **SWB-11** Each attempt shows its status, and a failed attempt its code, as visibly as a successful one.
- **SWB-12** Missing, not recorded, corrupt, truncated, partial and not applicable facts are each named as such, never shown as zero or as an empty list.
- **SWB-13** Amounts are exact, without floating-point rounding, and scripted amounts are labelled as synthetic.
- **SWB-14** Evidence text is shown as literal text in its own direction, never interpreted as markup ([trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries)).
- **SWB-15** Evidence the API withholds (document bodies, diffs, the working tree) is shown as unavailable with its reason, never as empty.
- **SWB-26** A step's admitted configuration says beside its profile that the story has its own storyteller prompt, when it has one ([SP-146](../../domain/story-play/REQUIREMENTS.md#development-inspection)), and never shows the text.
- **SWB-29** The view shows what the chosen attempt consumed and was given: input and output token counts, measured or named as partial or unknown; the amounts reserved and booked; the allowance at its admission; the configured skills; the pinned references; the story context it started from, meaning the passage before it and the chosen option; when each step and tool call was created, sent and ended; child steps with the tool call they belong to; each tool's version and receipt; the state of each dispatch to a provider; and the edition, provenance and document roles of its publication. (not built: the Story Play renewal, c638176d57, removed the Execution, Usage and Live preview tabs because they read fields the renewed inspection lacks, and 4f9c31662a restored only a part; [SP-140 to SP-149](../../domain/story-play/REQUIREMENTS.md#development-inspection) do not disclose these yet)

**States and layout.** Constrained by the [stack's remote-data states](../../../.agents/rules/stack-web.md#components) and [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **SWB-16** Each panel shows loading (announced politely), failure (an alert with a retry that hides the earlier rows, except when only a further page of Library changes failed: then they stay), empty (a message) and populated distinctly. The button that reads more Library changes shows that it is busy, takes no second press and keeps the focus, as "Try again" does; when the last page removes it, the focus goes to the heading of the Library changes.
- **SWB-17** The side panels can be opened, closed and resized by keyboard as window splitters, around a centre that keeps its position.
- **SWB-18** At narrow widths one side panel shows at a time and the page scrolls normally.
- **SWB-19** The workbench keeps one heading outline, and when concealment removes a panel that held focus, focus moves to the main content. (not built: in the embedded layout the documents panel, and its heading, precede the player screen's `h1` in DOM order; the resizable group lays panels out in DOM order and cannot show a later panel first)
- **SWB-20** Its controls, links, page frame, title, loading and read failures are the design system's.
- **SWB-21** The selected attempt lives in the address, survives a reload and is a browser history entry. (unverified: proven only in component tests against a stand-in for Next's `useSearchParams` and `pushState` integration; no real-browser journey)

**Public surface.** The package exports TypeScript source through its export map; consumers import only these entries.

- **SWB-24** `@offscreen/story-workbench-web` exports at runtime exactly `EmbeddedWorkbench` and `WorkbenchScreen`, and nothing else.
- **SWB-25** `@offscreen/story-workbench-web/server` exports at runtime exactly `loadCanInspect`, and nothing else.

## Files

Story Workbench is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                                                  | May import from           |
| ------------- | -------------------------------------------------------------------------------------- | ------------------------- |
| `screens/`    | What the workbench page mounts                                                         | `components/`             |
| `components/` | The part the story host mounts, the layout, the panels and the session that fills them | `hooks/`, `./`            |
| `hooks/`      | The stateful behaviors: the reads, the stream and the selection                        | `./`                      |
| `server/`     | The server-only capability check a route asks first                                    | none                      |
| `./`          | The public entry, the requests and the plain modules                                   | `screens/`, `components/` |

| File                                | Its job                                                                                                                                                                                                                                      | Must not hold                                                                   |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `index.ts`                          | The root entry: exports exactly `EmbeddedWorkbench` and `WorkbenchScreen` (SWB-24).                                                                                                                                                          | Anything but exports                                                            |
| `attempts.ts`                       | A story's attempts in order, which one is shown for a pick (SWB-6), and whether one is settled.                                                                                                                                              | How an attempt is shown (`components/steps-panel.tsx`)                          |
| `frames.ts`                         | What a stream message is: the frame it parses to, whether it confirms this owner and story (SWB-7), and how preview pieces join or break (SWB-10).                                                                                           | The connection, its timer or what a loss drops (`hooks/use-dev-events.ts`)      |
| `panels.ts`                         | The side panels' names and titles, which are open: what a saved choice means (SWB-22), and what shows and what a toggle does on a narrow screen (SWB-18).                                                                                    | Reading or writing storage (`hooks/use-panel-choice.ts`)                        |
| `poll-interval.ts`                  | How long until the next read without a live stream (SWB-9).                                                                                                                                                                                  | Whether to poll at all (`hooks/use-inspection-evidence.ts`)                     |
| `queries.ts`                        | The inspection read options and cache keys (SWB-5, SWB-23).                                                                                                                                                                                  | What a failure means (`refusals.ts`)                                            |
| `refusals.ts`                       | Which failure conceals everything read (SWB-2).                                                                                                                                                                                              | What disappears when it does (`components/workbench-shell.tsx`)                 |
| `hooks/use-attempt-pick.ts`         | The picked attempt, kept in the address as history entries (SWB-6, SWB-21).                                                                                                                                                                  | Which attempt a pick selects (`attempts.ts`)                                    |
| `hooks/use-concealment.ts`          | Whether this owner and story are concealed, and where focus goes as the panels leave (SWB-2, SWB-19).                                                                                                                                        | Which failure conceals (`refusals.ts`)                                          |
| `hooks/use-dev-events.ts`           | The one stream of a story while a panel is open: accepting, silence, loss and recovery, the reads it drops or repeats, and the live preview (SWB-7 to SWB-10, SWB-28).                                                                       | What a frame means (`frames.ts`)                                                |
| `hooks/use-inspection-evidence.ts`  | The one read of the evidence for the open panels: its stream with the attempt it follows (SWB-10), polling, the attempts and the shown one, the changes of its passage, and reporting that a read was refused (SWB-2, SWB-6, SWB-9, SWB-23). | How evidence looks (`components/files-panel.tsx`, `components/steps-panel.tsx`) |
| `hooks/use-is-narrow.ts`            | Whether the window is too narrow for columns (SWB-18).                                                                                                                                                                                       | Which panel then shows (`panels.ts`)                                            |
| `hooks/use-panel-choice.ts`         | Which panels are open now, and the one thing kept in browser storage (SWB-4, SWB-22).                                                                                                                                                        | What the stored text means (`panels.ts`)                                        |
| `components/embedded-workbench.tsx` | The workbench around a player screen, its panels closed until opened (SWB-4).                                                                                                                                                                | The panels and their state (`components/workbench-shell.tsx`)                   |
| `components/evidence-text.tsx`      | One recorded text, literal and in its own direction, or the name of why it is not there (SWB-12, SWB-14).                                                                                                                                    | Which text it is (`components/files-panel.tsx`, `components/steps-panel.tsx`)   |
| `components/files-panel.tsx`        | What the documents panel shows of an attempt: published documents, Library changes with their states, and workspace files (SWB-12, SWB-14 to SWB-16).                                                                                        | The changes read (`hooks/use-inspection-evidence.ts`)                           |
| `components/inspection-session.tsx` | Puts the two panels into their elements, each with its heading and the states of the steps read (SWB-16), and the picked attempt into them (SWB-6).                                                                                          | Any read (`hooks/use-inspection-evidence.ts`)                                   |
| `components/steps-panel.tsx`        | What the agent panel shows: the attempt choice, the attempt, its admitted configuration and the live preview (SWB-6, SWB-10 to SWB-14, SWB-26).                                                                                              | Which attempt a pick selects (`attempts.ts`)                                    |
| `components/workbench-layout.tsx`   | The arrangement of the toggles, the side panels' empty elements with their splitters, and the center that keeps its place (SWB-4, SWB-17, SWB-18).                                                                                           | Which panels are open (`components/workbench-shell.tsx`)                        |
| `components/workbench-shell.tsx`    | What surrounds a player screen: the open panels, the session that fills them, what concealment does, and the notice in place of a broken session (SWB-2, SWB-4, SWB-5).                                                                      | The evidence read (`hooks/use-inspection-evidence.ts`)                          |
| `screens/workbench-screen.tsx`      | The full workbench: its frame, heading and way back to the story (SWB-19, SWB-20).                                                                                                                                                           | The panels and their state (`components/workbench-shell.tsx`)                   |
| `server/capabilities.ts`            | `loadCanInspect`: the server-only capability check and what each answer means (SWB-1).                                                                                                                                                       | What a route does with the answer (the host, `apps/web`)                        |
| `server/index.ts`                   | The `server` entry: exports exactly `loadCanInspect` (SWB-25).                                                                                                                                                                               | Anything but exports                                                            |

## Invariants

- **SWB-22** No evidence is written to browser storage; only which panels are open may persist.
- **SWB-23** Evidence is read only while a panel that shows it is open, and nothing read is kept once that panel closes. A read is sent when a panel opens, when the participant asks, and by the stream and the intervals of SWB-8, SWB-9 and SWB-28; it is never retried, nor sent again on focus or when the browser reconnects, and offline it fails at once instead of waiting to be sent, because every inspection read is audited ([Story Play development inspection](../../domain/story-play/REQUIREMENTS.md#development-inspection)).
- **SWB-27** When an inspection read is refused because the session changed, everything read leaves the screen and the cache at once, with the page's owner scope ([AW-17](../authn/REQUIREMENTS.md)).

## Bounds

- **Policy:** the polling intervals (2 s while an attempt runs, 15 s otherwise, at most 30 s) and the stream silence limit (30 s): constants in [`src/poll-interval.ts`](src/poll-interval.ts) and [`src/hooks/use-dev-events.ts`](src/hooks/use-dev-events.ts). The silence limit is longer than Story Play's heartbeat policy.

## Not required

- The operators' investigation of a story in release ([investigation](../../../docs/product/experience/operator-investigation.md)): a separate operator surface under grants, not this development workbench.
- Existence in a release build: excluded by the host ([WEB-19, WEB-20](../../../apps/web/REQUIREMENTS.md)).
- Browsing the Library's history as a tree: no workbench consumer asks for it yet.
- Persisting panel sizes.

## Open questions

- SWB-10 judges a gap, and the first piece, within the whole attempt. That part goes when the numbers begin again with each model step, and SWB-30 replaces it (step 5 of [TURN-01](../../../work/open/turn-steps/PROPOSAL.md#order-of-work)). The rest of SWB-10 stays.
