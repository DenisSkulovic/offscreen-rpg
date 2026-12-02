# Start here: Offscreen RPG for a new human engineer

**The software is meant to sustain a fictional life, not merely generate the next paragraph.** A reader enters through prepared Play or a Story Prompt. A writer proposes scenes; Game Authority admits choices, effects and publication. Published scenes bind exact history. Forks are selected future behavior, not a First Playable requirement. Mechanics and clock participation are optional. See [the product](../product/README.md) and [engine authority](../technical/engine/selected-architecture.md).

## Three views of the system

**1. Selected logical behavior.** This picture does not select a service topology or imply a deployed mission.

```mermaid
flowchart TD
  P[Player intent or selected choice] --> A[Game Authority admission]
  A --> C[Captured state and Library]
  C --> W[Storyteller proposal]
  W --> G{Authority validates identity and effects}
  G -->|Valid| S[Committed scene and choices]
  G -->|Stale or unsafe| H[Hold or refuse]
  S --> P
```

The writer has creative freedom inside admission and publication limits. An accepted operation, completed generation and published scene are different events. [One turn](02-one-turn.md) explains the boundary.

**2. Actual engineering layers.** Standing is read from main `cde39d3cc087d7ebfa07c37c99386198a4b47d78` and the dated receipts, not a fresh runtime run.

| Layer | Current evidence boundary |
| --- | --- |
| Local infrastructure | Established local platform; component-specific evidence and operational limits. [Runtime and deployment](06-runtime-and-deployment.md) |
| Generic execution | Agent Core accepted source; native Temporal host dev E1: 5/5 plain probes, 29/29 Core cases, graceful Worker replacement. Not hard-crash/release proof or a real story consumer. [Native owner](../technical/platform/execution-and-delivery.md#native-temporal-host-foundation-durable-execution-e1) |
| Agent Worker E1 | Accepted source, native `normal` failed (`agent-exec-lease`), remaining matrix NOT RUN. [Worker owner](../technical/platform/agent-worker.md) |
| API and browser | Legacy Nest/Next application exists; ratified API/Next E1 foundations are not established as integrated new hosts by this snapshot. [Client](../technical/client/architecture.md) · [HTTP](../technical/platform/http-api-and-client-contracts.md) |
| Story, rules and knowledge | Exploratory legacy source, with narrowly evidenced mechanisms. [Package map](../../packages/README.md); no general campaign engine acceptance |

**3. First Playable convergence.** The [programme overview](../../work/undertakings/open/first-playable-campaign/OVERVIEW.md) owns the current milestone and dependency map: an authenticated narrative-only campaign through at least five model-authored scenes, aiming at ten, with facts and choices retained after reload. New campaign, knowledge and guarded inference foundations and their integrations must still converge. The milestone is not shared play, full mechanics, mandatory forking, or production hosting. Consult the programme, not this explanatory page, for live planning state.

## The shortest map

**Legacy click-path specimen**, source inspected at `undertaking/storyteller-workshop@e2c0e751` (2026-11-23). The following picture and detailed package table are retained for tracing that implementation, not as a successor deployment diagram. The full cold-Kind scene-2/fork proof was cancelled, not passed.

```mermaid
flowchart TB
  P["Player in a browser"] --> W["Web: Next.js / React<br/>pages and interactions"]
  W --> A["API: NestJS<br/>login, owner checks, HTTP"]
  A --> G["Game Authority<br/>private authoritative story operations"]
  G --> E["Story Engine<br/>the game rules and use cases"]
  E --> D[("PostgreSQL<br/>identity, stories, operations, events")]
  E --> S[("DocumentStore / S3<br/>immutable Library roots and checkpoints")]
  D --> O["Outbox relay<br/>delivers accepted work"]
  O --> T["Temporal<br/>coordinates delayed/retryable work"]
  T --> X["Worker: control / executor<br/>scripted result, saved proposal"]
  X --> G
  G --> A
  A --> W
```

This is a **composite** picture of the important journeys, not a claim that opening the home page launches all these services. Some paths run inside the API in **embedded mode**; in **distributed mode**, the API's `StorySeam` calls Game Authority over private HTTP. The outbox does not execute a story itself. Temporal orchestrates tasks, but game truth is only real after authoritative state is committed. A Storyteller result is a *proposal*, not permission to alter game state, and neither this diagram nor the source it summarizes proves a live turn. Read [system owners](01-system-and-ownership.md) and [one turn](02-one-turn.md) for deeper treatment.

## Two meanings of “where it lives”

| Place | Human translation | Does it own the game's truth? |
| --- | --- | --- |
| `apps/web` | The screens: landing, sign-in, stories, Play, Admin | No. UI cache displays server state |
| `apps/api` | Public HTTP reception; session, permissions, routes | Not by virtue of being an API. It delegates business operations |
| `apps/game-authority` | Private HTTP boundary for launch, start, resolution, fork, reads and Storyteller custody/publication roles | It exposes/hosts authority, with game logic in shared engine modules |
| `apps/worker` | Outbox delivery and Temporal Activities | No; it cannot declare a scene published merely because work finished |
| `packages/story-engine` | Core story, campaign, generation and Storyteller use cases | Implements authority and state transitions invoked by app composition |
| `packages/storyteller` | Task shapes, profiles, scripted/provider generation helpers | A writer library, not the game ledger |
| `packages/workflows` | Temporal workflows and contracts | Timing/orchestration, not final business authority |
| `packages/foundation/db` | Schema and DB access tools | Official relational ledger |
| `packages/documents` | Exact-version immutable documents/Library and checkpoint storage | Official content-addressed source, with DB references |
| Domain interface packages (`story-interface`, `admin-interface`, `identity-interface`, `lab-interface`, …) | Shared wire validation and transport types (retired monolithic `@offscreen/contracts`) | Makes components agree about data |
| `packages/admin` | Staff identity, permissions and support operations | Separate staff powers with explicit gates |
| `packages/game` | Game-specific mechanics/rules components | Not automatically a separate process |
| `infra/kubernetes/lab` | Historical name for disposable local cluster/runtime work | **Not** a fifth product service; the term's boundaries need SEM01 audit |

**Naming caution:** historical packet codes in test harnesses and compatibility references are *not* architectural vocabulary. `packages/application` does not exist in the source tree; a guide or evidence note that cites it records a historical path. `packages/story-engine` is the current owner for many modules formerly reached through it. Confirm actual imports before following an old link, and use the [package map](../../packages/README.md) for the present tree.

## Choose a journey, not a package

| You want to understand… | Start here | Key question |
| --- | --- | --- |
| Anonymous landing, GitHub sign-in and private pages | [11. Visitor and session](11-visitor-and-session.md) | Who knows the user's identity? |
| Create a story and choose the Storyteller | [12. Creating a story](12-creating-a-story.md) | Why are there two creation paths? |
| A choice becomes scene 2, and a past scene becomes a fork | [13. Playing and forking](13-playing-and-forking.md) | When is a scene truly committed? |
| Staff sign-in, case, player lookup and restricted evidence | [14. Admin tour](14-admin-tour.md) | Why is a player session insufficient? |
| Deep technical detail after the first pass | [Existing architecture chapters](README.md#choose-the-question-you-want-answered) | What transactions, caches, failures and exact roots are involved? |

## Three kinds of “done”

```mermaid
flowchart LR
  I["1. Code exists<br/>CURRENT SOURCE"] --> L["2. Named focused tests pass<br/>LOCAL PROOF"]
  L --> R["3. A real player completes it<br/>LIVE PROOF"]
```

**Do not skip a box.** A selected design, or a documentation Change that records one, sits before the first box: it is not code at all. A source join of a construction Change reaches only the first box. The provider-free distributed turn has code and focused local tests, including source-only HTTP/fixture/SQL helpers. The repository's tracked acceptance status does **not** establish one complete cold Kind scene-2 and independent fork, nor an authorized real-LLM continuation. [STATUS](../../STATUS.md) owns evidence; [implementation roadmap](../../work/IMPLEMENTATION-ROADMAP.md) owns execution milestones; the TURN03 cold-cluster proof was cancelled on 2026-11-27 and none of its gates is a pending claim.

## Read code without getting buried

1. Start at the **page** or **event handler** that corresponds to what the human did.
2. Find the outgoing **HTTP method + path**. In Nest, locate the controller method with matching decorator.
3. Find the **business owner** that controller calls (`StorySeam` or an engine application).
4. Ask what changes durably: **SQL row, outbox notice, immutable document root, checkpoint**?
5. If response is **202**, follow the background execution and eventual authoritative **GET**. The response did *not* mean scene 2 existed.
6. For any command ask: **Who is allowed, what is the operation ID, what happens after a timeout, what prevents duplicate effects?**

Example source trail: [Play screen](../../apps/web/src/features/play/view.tsx) → [resolution hook](../../apps/web/src/features/play/use-resolution-command.ts) → [Nest story command](../../apps/api/src/modules/stories/controllers/story-commands.ts) → [private Story Seam](../../apps/api/src/modules/stories/game-authority-client.ts) → [Game Authority server](../../apps/game-authority/src/server.ts) → [Story Engine](../../packages/story-engine/README.md). Only read the next file after the previous one answers your question.

## What these diagrams do *not* settle

This guide is a reading aid: nothing it draws is selected architecture, and it records no decision. It intentionally does not decide whether the newer direct prompt launch or the older draft/opening path should be removed; whether the `lab` path is well named; or whether all current modules are justified. Those are genuine design/audit questions, not permission to rename code during a documentation change. [SEM01](../../work/changes/backlog/quality-evaluation/2026-11-23--sem01-semantic-debt-and-codebase-inventory/CHANGE.md) owns the broader source-based architectural/semantic debt inventory.

**Maintenance rule:** when a source owner changes a route, update its journey page and source anchor in the same accepted Change. Keep permanent selected requirements in `docs/product` and `docs/technical`; these pages are descriptive maps with dated inspection labels. Do not paint a target path as already proved.
