# Product specification restructure

**Problem.** `docs/product/` holds the owner's accepted product intent, but its structure and format do not meet the [product documentation rule](../../../.agents/rules/product-documentation.md). Requirements are mixed with increment scope, standing, history, mechanism and visual design, and one fact is often spread across several documents. The intent itself is sound. This proposal **redistributes** it into the rule's document types without changing its meaning.

**Approach.**

- The draft specification is written under [`product/`](product/), mirroring the final `docs/product/` layout. `docs/product/` stays authoritative until cutover.
- Every legacy section has a row in the [harvest ledger](HARVEST.md) naming where its content goes. Accepted intent moves to its owning document with its meaning unchanged. Increment scope goes to ROADMAP, standing to STATUS, mechanism to system or component requirements, visual language to the design system, and open items become `Needs clarification` notes in their owning document. Only history and standing narration are dropped; Git keeps them.
- Documents are written one at a time in derivation order (vision, stakeholders, glossary, story, Storyteller, experience, policies, admin, scenarios). Before each one, every legacy section that feeds it is read in full. Nothing becomes requirement text without the owner's acceptance.
- **Cutover** is one change: the draft replaces `docs/product/`, inbound links (to the legacy pages and to this draft, such as the design system's visual language) are repointed, ROADMAP is rewritten in the new vocabulary, and the legacy files are deleted. It is allowed only when every ledger row is done and the draft passes the product documentation audit.

## Owner decisions

| Decision                                                                                                                                                                                                                                                                                                                                                     | Effect on the specification                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Co-op is the shape from the start: the first iteration is a co-op game with at most one participant, not a solo game. Multi-participant play stays distant vision.                                                                                                                                                                                           | A vision pillar and an invariant in `story/participation.md`; every story document states its rules for participants                                                           |
| Authors of prepared experiences are the project team, not a product user class.                                                                                                                                                                                                                                                                              | Prepared experiences are owned by `story/configuration.md`; no authoring surface                                                                                               |
| The Library and workbench are the Storyteller's workspace. Players do not see their contents by default; optional player visibility is open. Developers and operators see everything. Players see what the Storyteller is doing (reading, writing), never a bare spinner.                                                                                    | `storyteller/library-and-workbench.md`; visibility as Needs clarification; activity indication in `experience/reading-and-choosing.md`; inspection in `admin/investigation.md` |
| A terminal mode is a possible future, not part of the first iteration. The client is Next.js and React.                                                                                                                                                                                                                                                      | Needs clarification note; no terminal surface                                                                                                                                  |
| Player-side purchases and allowances are open and not a priority.                                                                                                                                                                                                                                                                                            | Needs clarification note in `policies/charges-and-spending.md`                                                                                                                 |
| The product is story co-creation with a writer: the Storyteller writes, participants steer through offered interventions, as a character, a group or a hand above the story.                                                                                                                                                                                 | The first vision pillar; `story/participation.md`                                                                                                                              |
| The current aim is limited: the Storyteller writes in its workspace and Library, participants read the passages it provides and choose among the options it offers. D&D-style mechanics will be supported later. Co-op stays, with or without mechanics.                                                                                                     | D&D stays in `story/mechanics.md`, marked `(not built)`                                                                                                                        |
| It is not a game and not an RPG: no gameplay. It is co-creating any story with a writer, as the hand of god. Time belongs to the writer as a narrative instrument; the story does not progress while participants are away.                                                                                                                                  | Vision rewritten; the rule's game design type becomes the story specification under `story/`; possessions and space fold into mechanics and worlds                             |
| Forks from any published passage stay, as a later capability. The product is renamed Storyhand, since it is neither offscreen nor an RPG; repository, package and hosting names are a separate change. Content guardrails, including stories set in existing franchises, are a later question.                                                               | History pillar keeps forks; the specification uses Storyhand; a Needs clarification note in `policies/content-safety.md`                                                       |
| Real-time life is not part of the product: earned progression, real elapsed time for actions, absence and response windows, unattended routines, notifications, and the long-life benchmarks. It is kept as an idea for later inspiration, not deleted. Worlds of many participants are likewise kept as an idea.                                            | Their content moves to backlog ideas `work/backlog/real-time-life/` and `work/backlog/large-shared-worlds/`; no spec documents for time, absence or notifications              |
| `story/configuration.md` is its own document (decided by the agent on standards).                                                                                                                                                                                                                                                                            | It owns how the independent choices combine, prepared vs custom stories, and what a campaign may lock; each system owns the meaning of its own option                          |
| Creative qualities (tone, rhythm, initiative, surprise) are words in the profile and direction, not settings; the legacy tag system is dropped. Mid-story a participant may switch the profile or give a guidance note; a prepared experience may restrict those adjustments. The story archive stays, spoiler-hidden by default.                            | `storyteller/profiles-and-settings.md`, `storyteller/library-and-workbench.md`; real-time settings go to the backlog idea                                                      |
| The interface is in English; a story may be in any language, by default that of its Story Prompt or prepared experience. Per-step cost confirmation, deleting a single story and wait-time targets are decided later.                                                                                                                                        | `foundations/stakeholders.md`, `story/configuration.md`; Needs clarification notes in the policies                                                                             |
| The admin specification holds only accepted intent: the charter's jobs and personas, operator authority principles, the first operator release and workspace visibility. The proposed back office (grant catalog, action lifecycle, command center, player 360, live operations, commercial actions, AI investigation tiers) moves intact to a backlog idea. | `admin/` has four documents; `work/backlog/operator-back-office/` at cutover                                                                                                   |
| A step that fails without publishing costs the participant nothing; the platform bears that expense against its own ceilings.                                                                                                                                                                                                                                | Charges policy, the spending system and the Usage requirements state it, `(not built)`; Usage construction must implement it                                                   |
| The exact rules of a rules family (such as the D&D subset) are the requirements of a future rules-family component, written when it is built; the legacy text waits in a backlog proposal.                                                                                                                                                                   | `work/backlog/rules-family/`                                                                                                                                                   |

## Target tree

```text
README.md                         router only

foundations/
  vision.md                       why it exists, for whom, design pillars, non-goals
  stakeholders.md                 participants, operators, portfolio visitors, affected parties; goals, constraints, journeys
  glossary.md                     one definition per product term

story/
  participation.md                the story as the continuing unit; participants (at most one at first); steering through a character, a group or as the hand of god
  options-and-choices.md          the options a participant is offered, choosing, how a choice becomes the published continuation
  worlds-and-entities.md          settings, sparse identity, when a person, place or object becomes part of the story's record
  knowledge-and-perspective.md    who knows what; a viewpoint never transfers knowledge or decisions
  continuity-and-history.md       what is recorded, consequences, published history, revisiting the past
  mechanics.md                    optional rules families (D&D first, not built): their authority over prose, checks, chance, abilities, possessions
  configuration.md                prepared experience or custom story; independent choices; what a story locks

storyteller/
  role-and-authority.md           proposes, never commits; limits on mechanics, time, spend and canon
  creative-behavior.md            freedoms, quality criteria, initiative, developments, choices, endings, ordinary life
  profiles-and-settings.md        profiles, settings, canon invention policy, tags, changes during play
  memory-and-research.md          investigative writing from durable sources, what it remembers, history and current truth
  library-and-workbench.md        the Storyteller's workspace: corpus, sources, canon layers

experience/
  first-contact.md                landing, sign-in, the public demo, the first story
  stories-home.md                 a participant's stories, drafts, resuming
  story-creation.md               Play a prepared experience, Customize, or write a Story Prompt
  reading-and-choosing.md         current passage, choosing, Storyteller activity while it works, denied, error, stale offer, lost connection
  story-context.md                people, places, possessions and threads shown when useful and permitted
  journal-and-return.md           returning after a break, reading a long history, checkpoints, starting a fork
  settings.md                     participant settings

policies/
  privacy-and-data.md             personal data, retention, export, erasure
  charges-and-spending.md         what costs money, limits, never charged twice, uncertain cost
  content-safety.md
  accessibility.md                conformance level
  responsiveness.md               perceived waits; the first result without a long wait

admin/
  stakeholders.md                 why the operator product exists, operator jobs and personas
  authority.md                    grants, what operators see, attributed and honest actions
  accounts-and-spending.md        find an account, read its spending, set its limit
  investigation.md                why a story turned out as it did, including the Storyteller's workspace

scenarios/
  prepared-play.md, one-word-story.md, conscious-galaxy.md, long-callback.md, fork-from-the-past.md
```

The tree may change as documents are harvested; a change is recorded here and in the ledger.

## Notes for later documents

- **Configuration and Storyteller:** the participant's wishes about the experience live in the Story Prompt and Storyteller instructions, which become a governing document the Storyteller works from, not hard settings.
- **Co-op:** keep it unspecified beyond the invariants already written; do not define co-op behavior until it is worked on.

## Content for other owners at cutover

- **ROADMAP:** the first iteration allows one participant per story (the specification states several, with more than one `(not built)`).
- **Backlog ideas:** `work/backlog/real-time-life/`, `work/backlog/large-shared-worlds/` and `work/backlog/operator-back-office/`, each holding the legacy text its ledger rows name.

## Progress

| Step | Document                               | State                                                                                                               |
| ---- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 0    | Capability map and harvest ledger      | Done                                                                                                                |
| 1    | `foundations/vision.md`                | Accepted by the owner; product name Storyhand                                                                       |
| 2    | `foundations/stakeholders.md`          | Accepted by the owner; desktop browser first, phones and tablets later                                              |
| 3    | `foundations/glossary.md`              | Accepted by the owner; passages decoupled from options                                                              |
| 4    | `story/participation.md`               | Accepted by the owner                                                                                               |
| 5    | `story/options-and-choices.md`         | Accepted by the owner; free-text steering is a later experiment                                                     |
| 6    | `story/knowledge-and-perspective.md`   | Accepted by the owner; stance belongs to each option                                                                |
| 7    | `story/worlds-and-entities.md`         | Accepted by the owner                                                                                               |
| 8    | `story/continuity-and-history.md`      | Accepted by the owner                                                                                               |
| 9    | `story/mechanics.md`                   | Accepted by the owner                                                                                               |
| 10   | `story/configuration.md`               | Accepted by the owner; what a story is stays fixed, a few adjustments such as switching the Storyteller are allowed |
| 11   | `storyteller/role-and-authority.md`    | Accepted by the owner                                                                                               |
| 12   | `storyteller/creative-behavior.md`     | Accepted by the owner                                                                                               |
| 13   | `storyteller/profiles-and-settings.md` | Accepted by the owner                                                                                               |
| 14   | `storyteller/memory-and-research.md`   | Accepted by the owner                                                                                               |
| 15   | `storyteller/library-and-workbench.md` | Accepted by the owner                                                                                               |
| 16   | `experience/first-contact.md`          | Drafted; awaiting owner review                                                                                      |
| 17   | `experience/stories-home.md`           | Drafted; awaiting owner review                                                                                      |
| 18   | `experience/story-creation.md`         | Drafted; awaiting owner review                                                                                      |
| 19   | `experience/reading-and-choosing.md`   | Drafted; awaiting owner review                                                                                      |
| 20   | `experience/story-context.md`          | Drafted; awaiting owner review                                                                                      |
| 21   | `experience/journal-and-return.md`     | Drafted; awaiting owner review                                                                                      |
| 22   | `experience/settings.md`               | Drafted; awaiting owner review                                                                                      |
| 23   | `policies/privacy-and-data.md`         | Drafted; awaiting owner review                                                                                      |
| 24   | `policies/charges-and-spending.md`     | Drafted; awaiting owner review                                                                                      |
| 25   | `policies/content-safety.md`           | Drafted; awaiting owner review                                                                                      |
| 26   | `policies/accessibility.md`            | Drafted; awaiting owner review                                                                                      |
| 27   | `policies/responsiveness.md`           | Drafted; awaiting owner review                                                                                      |
| 28   | `admin/stakeholders.md`                | Drafted; awaiting owner review                                                                                      |
| 29   | `admin/authority.md`                   | Drafted; awaiting owner review                                                                                      |
| 30   | `admin/accounts-and-spending.md`       | Drafted; awaiting owner review                                                                                      |
| 31   | `admin/investigation.md`               | Drafted; awaiting owner review                                                                                      |
| 32   | `scenarios/` (five scenarios)          | Drafted; awaiting owner review                                                                                      |
