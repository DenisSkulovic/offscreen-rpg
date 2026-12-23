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

- **SWB-4** Embedded panels never remount or change the player screen they surround, and read nothing while every panel is closed or the story is not yet known.
- **SWB-5** When the owner or the story changes, nothing read for the previous one stays on screen, and an answer for an earlier selection is never shown.
- **SWB-6** A picked attempt stays selected while updates arrive; without a pick, the view follows the latest attempt.

**Currency.** Constrained by [authorization](../../../docs/system/identity-and-access.md#authorization) (a push channel is not authentication) and Story Play's [best effort](../../domain/story-play/REQUIREMENTS.md#best-effort) for hints and preview.

- **SWB-7** Stream events are accepted only after the stream confirms this owner and this story; any other first event closes it.
- **SWB-8** A stream that fails or stays silent past the silence policy counts as lost: the evidence shown is hidden until an authorized read succeeds again.
- **SWB-9** Without a live stream, the evidence is refreshed by authorized reads at bounded, backing-off intervals, and a refresh re-reads rows that changed in place.
- **SWB-10** Live preview is labelled provisional and never shown as a result; after a gap in its sequence it shows as interrupted for that step, and where the stream carries none it shows as unavailable.

**Honest evidence.** Constrained by [honest observations](../../../docs/system/observability-and-operability.md#invariants).

- **SWB-11** Each attempt shows its status, and a failed attempt its code, as visibly as a successful one.
- **SWB-12** Missing, not recorded, corrupt, truncated, partial and not applicable facts are each named as such, never shown as zero or as an empty list.
- **SWB-13** Amounts are exact, without floating-point rounding, and scripted amounts are labelled as synthetic.
- **SWB-14** Evidence text is shown as literal text, never interpreted as markup ([trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries)).
- **SWB-15** Evidence the API withholds (document bodies, diffs, the working tree) is shown as unavailable with its reason, never as empty.
- **SWB-26** A step's admitted configuration says beside its profile that the story has its own storyteller prompt, when it has one ([SP-146](../../domain/story-play/REQUIREMENTS.md#development-inspection)), and never shows the text.

**States and layout.** Constrained by the [stack's four states](../../../.agents/rules/stack-web.md#components) and [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **SWB-16** Each panel shows loading (announced politely), failure (an alert with a retry that hides the earlier rows), empty (a message) and populated distinctly.
- **SWB-17** The side panels can be opened, closed and resized by keyboard as window splitters, around a centre that keeps its position.
- **SWB-18** At narrow widths one side panel shows at a time and the page scrolls normally.
- **SWB-19** The workbench keeps one heading outline, and when concealment removes a panel that held focus, focus moves to the main content. (not built: in the embedded layout the documents panel, and its heading, precede the player screen's `h1` in DOM order; the resizable group lays panels out in DOM order and cannot show a later panel first)
- **SWB-20** Its controls are the design system's primitives and its links use the link token. (inspection)
- **SWB-21** The selected attempt and tab live in the address, survive a reload and are browser history entries. (unverified: proven only in component tests against a stand-in for Next's `useSearchParams` and `pushState` integration; no real-browser journey)

**Public surface.** The package exports TypeScript source through its export map; consumers import only these entries.

- **SWB-24** `@offscreen/story-workbench-web` exports at runtime exactly `EmbeddedWorkbench` and `WorkbenchScreen`, and nothing else.
- **SWB-25** `@offscreen/story-workbench-web/server` exports at runtime exactly `loadCanInspect`, and nothing else.

## Files

Story Workbench is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                              | May import from               |
| ------------- | ------------------------------------------------------------------ | ----------------------------- |
| `screens/`    | What a workbench page or the development story host mounts         | `components/`, `hooks/`, `./` |
| `components/` | The layout, the panels and the session that fills them             | `hooks/`, `./`                |
| `hooks/`      | The stateful behaviors: the stream, the width and the panel choice | `./`                          |
| `server/`     | The server-only capability check a route asks first                | none                          |
| `./`          | The public entry, the requests and the plain modules               | `screens/`                    |

| File                                | Its job                                                                                                                                                                                             | Must not hold                                                                          |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `index.ts`                          | The root entry: exports exactly `EmbeddedWorkbench` and `WorkbenchScreen` with their props (SWB-24).                                                                                                | Anything but exports                                                                   |
| `attempts.ts`                       | A story's attempts in order, which one is shown for a pick (SWB-6), and whether one is settled.                                                                                                     | How an attempt is shown (`components/steps-panel.tsx`)                                 |
| `frames.ts`                         | What a stream message is: the frame it parses to, whether it confirms this owner and story (SWB-7), and how preview pieces join or break (SWB-10).                                                  | The connection, its timer or what a loss drops (`hooks/use-dev-events.ts`)             |
| `panels.ts`                         | Which side panels are open: what a saved choice means (SWB-22), and what shows and what a toggle does on a narrow screen (SWB-18).                                                                  | Reading or writing storage (`hooks/use-panel-choice.ts`)                               |
| `poll-interval.ts`                  | How long until the next read without a live stream (SWB-9).                                                                                                                                         | Whether to poll at all (`components/inspection-session.tsx`)                           |
| `queries.ts`                        | The inspection read options and cache keys (SWB-5, SWB-23).                                                                                                                                         | What a failure means (`refusals.ts`)                                                   |
| `refusals.ts`                       | Which failure conceals everything read (SWB-2).                                                                                                                                                     | What disappears when it does (`screens/workbench-screen.tsx`)                          |
| `start-read.ts`                     | Starts a read from a callback, leaving its failure to the query state.                                                                                                                              | Any read's address or options (`queries.ts`)                                           |
| `hooks/use-dev-events.ts`           | The stream of one story: opening, accepting, silence, loss and recovery, and the reads it drops or repeats (SWB-7 to SWB-10).                                                                       | What a frame means (`frames.ts`)                                                       |
| `hooks/use-is-narrow.ts`            | Whether the window is too narrow for columns (SWB-18).                                                                                                                                              | Which panel then shows (`panels.ts`)                                                   |
| `hooks/use-panel-choice.ts`         | Which panels are open now, and the one thing kept in browser storage (SWB-4, SWB-22).                                                                                                               | What the stored text means (`panels.ts`)                                               |
| `components/files-panel.tsx`        | The documents panel: published documents, Library changes and workspace files, each with its states (SWB-12, SWB-14 to SWB-16).                                                                     | The changes read (`components/inspection-session.tsx`)                                 |
| `components/inspection-session.tsx` | The one read of the evidence for the open panels, its polling and the changes of the chosen passage, put into the panel elements; reports concealment (SWB-2, SWB-9, SWB-23).                       | How evidence looks (`components/files-panel.tsx`, `components/steps-panel.tsx`)        |
| `components/read-state.tsx`         | A failed read as an alert with its retry (SWB-16).                                                                                                                                                  | Which read failed or when (`components/files-panel.tsx`, `components/steps-panel.tsx`) |
| `components/steps-panel.tsx`        | The agent panel: the attempt choice, the attempt, its admitted configuration and the live preview, with their states (SWB-6, SWB-10 to SWB-14, SWB-16, SWB-26).                                     | Which attempt a pick selects (`attempts.ts`)                                           |
| `components/workbench-layout.tsx`   | The panel toggles, the resizable side panels and the center that keeps its place (SWB-4, SWB-17, SWB-18).                                                                                           | Which panels are open (`screens/workbench-screen.tsx`)                                 |
| `screens/workbench-screen.tsx`      | The embedded and full workbench: the full one's heading and way back to the story, the address-owned selection, the open panels, concealment and where focus goes (SWB-2, SWB-5, SWB-19 to SWB-21). | The evidence read (`components/inspection-session.tsx`)                                |
| `server/capabilities.ts`            | `loadCanInspect`: the server-only capability check and what each answer means (SWB-1).                                                                                                              | What a route does with the answer (the host, `apps/web`)                               |
| `server/index.ts`                   | The `server` entry: exports exactly `loadCanInspect` (SWB-25).                                                                                                                                      | Anything but exports                                                                   |

## Invariants

- **SWB-22** No evidence is written to browser storage; only which panels are open may persist.
- **SWB-23** Evidence is read only while a panel that shows it is open, and nothing read is kept once that panel closes, because every inspection read is audited ([Story Play development inspection](../../domain/story-play/REQUIREMENTS.md#development-inspection)).
- **SWB-27** When an inspection read is refused because the session changed, everything read leaves the screen and the cache at once, with the page's owner scope ([AW-17](../authn/REQUIREMENTS.md)).

## Bounds

- **Policy:** the polling intervals (2 s while an attempt runs, 15 s otherwise, at most 30 s) and the stream silence limit (30 s): constants in [`src/poll-interval.ts`](src/poll-interval.ts) and [`src/hooks/use-dev-events.ts`](src/hooks/use-dev-events.ts). The silence limit is longer than Story Play's heartbeat policy.

## Not required

- The operators' investigation of a story in release ([investigation](../../../docs/product/experience/operator-investigation.md)): a separate operator surface under grants, not this development workbench.
- Existence in a release build: excluded by the host ([WEB-19, WEB-20](../../../apps/web/REQUIREMENTS.md)).
- Browsing the Library's history as a tree: no workbench consumer asks for it yet.
- Persisting panel sizes.
