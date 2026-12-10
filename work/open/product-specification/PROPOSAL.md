# Product specification restructure

**Problem.** `docs/product/` holds the owner's accepted product intent, but its structure and format do not meet the [product documentation rule](../../../.agents/rules/product-documentation.md). Requirements are mixed with increment scope, standing, history, mechanism and visual design, and one fact is often spread across several documents. The intent itself is sound. This proposal **redistributes** it into the rule's document types without changing its meaning.

**Approach.**

- The draft specification is written under [`product/`](product/), mirroring the final `docs/product/` layout. `docs/product/` stays authoritative until cutover.
- Every legacy section has a row in the [harvest ledger](HARVEST.md) naming where its content goes. Accepted intent moves to its owning document with its meaning unchanged. Increment scope goes to ROADMAP, standing to STATUS, mechanism to system or component requirements, visual language to the design system, and open items become `Needs clarification` notes in their owning document. Only history and standing narration are dropped; Git keeps them.
- Documents are written one at a time in derivation order (vision, stakeholders, glossary, gameplay, Storyteller, experience, policies, admin, scenarios). Before each one, every legacy section that feeds it is read in full. Nothing becomes requirement text without the owner's acceptance.
- **Cutover** is one change: the draft replaces `docs/product/`, inbound links are repointed, and the legacy files are deleted. It is allowed only when every ledger row is done and the draft passes the product documentation audit.

## Owner decisions

| Decision | Effect on the specification |
| --- | --- |
| Co-op is the shape from the start: the first iteration is a co-op game with at most one participant, not a solo game. Multi-participant play stays distant vision. | A vision pillar and an invariant in `gameplay/story-and-participation.md`; every gameplay document states its rules for participants |
| Authors of prepared experiences are the project team, not a product user class. | Prepared experiences are owned by `gameplay/story-configuration.md`; no authoring surface |
| The Library and workbench are the Storyteller's workspace. Players do not see their contents by default; optional player visibility is open. Developers and operators see everything. Players see what the Storyteller is doing (reading, writing), never a bare spinner. | `storyteller/library-and-workbench.md`; visibility as Needs clarification; activity indication in `experience/play.md`; inspection in `admin/investigation.md` |
| A terminal mode is a possible future, not part of the first iteration. The client is Next.js and React. | Needs clarification note; no terminal surface |
| Player-side purchases and allowances are open and not a priority. | Needs clarification note in `policies/charges-and-spending.md` |
| `story-configuration.md` is its own document (decided by the agent on standards). | It owns how the independent choices combine, prepared vs custom stories, and what a campaign may lock; each system owns the meaning of its own option |

## Target tree

```text
README.md                         router only

foundations/
  vision.md                       why it exists, for whom, design pillars, non-goals
  stakeholders.md                 participants, operators, portfolio visitors, affected parties; goals, constraints, journeys
  glossary.md                     one definition per product term

gameplay/
  story-and-participation.md      the story as the continuing unit; participants (at most one at first); viewpoint, focus, acting through actors
  worlds-and-entities.md          settings, sparse identity, when a person, place or object becomes continuity-relevant
  actions-and-activities.md       intentions, choices, actions and activities, commitment and completion, itineraries, prepared local life
  time-and-pace.md                pace configurations, clock participation, durations, calendars, deadlines; what never ages the world
  absence.md                      response windows, unattended play under accepted rules, bounded plans, pause and resume
  mechanics.md                    optional rule families and their authority over prose, checks and chance, visible rolls
  possessions.md                  ownership, quantity, exchanges, earned value
  space-and-movement.md           places, travel, maps where a world has them
  knowledge-and-perspective.md    who knows what; a viewpoint never transfers knowledge or authority
  continuity-and-history.md       what is recorded, consequences and risk, committed history, scene checkpoints and forks
  story-configuration.md          prepared experience or custom story; independent choices; what a campaign locks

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
  play.md                         current passage, choosing, waiting and Storyteller activity, denied, error, stale offer, lost connection
  story-context.md                people, places, possessions and threads shown when useful and permitted
  journal-and-return.md           returning after absence, reading a long history, checkpoints, starting a fork
  notifications.md                contact outside the session, quiet hours
  settings.md                     participant settings

policies/
  privacy-and-data.md             personal data, retention, export, erasure
  charges-and-spending.md         what costs money, limits, never charged twice, uncertain cost
  content-safety.md
  accessibility.md                conformance level
  responsiveness.md               perceived waits; the first result without a long wait

admin/
  stakeholders.md                 operator roles and personas
  authority.md                    grants, delegated player access, governance
  command-center.md               operator home and insights
  player-360.md                   support view of one player
  investigation.md                "why did this happen?", including the Storyteller's workspace
  worlds-and-releases.md          releasing worlds, adoption, emergency controls
  commercial-operations.md        offers, entitlements, trust actions

scenarios/
  harbor-and-return.md            the first walkthrough
  <one file per legacy acceptance and long-life benchmark narrative>
```

The tree may change as documents are harvested; a change is recorded here and in the ledger.

## Progress

| Step | Document | State |
| --- | --- | --- |
| 0 | Capability map and harvest ledger | Done |
| 1 | `foundations/vision.md` | Next |
