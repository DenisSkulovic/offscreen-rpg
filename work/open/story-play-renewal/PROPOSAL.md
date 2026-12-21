# Story Play renewal | design proposal

**State:** Baselined

**Standing:** **owner-approved 2026-12-18** ("proceed" on the decision briefing): D1 to D6 as recommended, with D2 option A, the roadmap's scope. [Design review 01](reviews/design-review-01.md) was REVISE, and every finding is answered here ([disposition](#review-01-disposition)). The revision was not re-reviewed before approval. The baseline is promoted into the [Story Play set](../../../packages/domain/story-play/REQUIREMENTS.md) and its dependents. Next: the specification tests, then a construction epic. Approval authorizes neither live spending nor merging into `main`. Nothing here authorizes source changes. Rigor level 3 ([rigor levels](../../../WORKFLOW.md#rigor-levels)): a redesign of the package that composes money, durable execution and the story's authoritative history.

**Requirement set:** baselined as [Story Play requirements](../../../packages/domain/story-play/REQUIREMENTS.md). Target interface: [E1-INTERFACE.md](E1-INTERFACE.md); verification plan: [VERIFICATION.md](VERIFICATION.md). Reviews go in `reviews/`.

## Problem

`@offscreen/story-play` is the unit that makes a story move: it starts a story, runs the Storyteller for each passage and publishes the result. Today it is 25,000 lines of source and 15,000 lines of tests, built mostly before the requirements-first process. Its requirement set ([current](../../../packages/domain/story-play/REQUIREMENTS.md)) was written by recording what the code does, so it fixes incidental mechanisms in place. Examples: signed quotes with consent tokens, command receipts compared by canonical intent, a separate foundation publication followed by an automatically admitted opening, a blocked-opening state with its own command, retained private drafts, and a compatibility path for admissions frozen at an old commit. Meanwhile capabilities the product needs for a real story are missing or shallow:

| Product requirement                                                                                                                                                               | Today                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| An option says what is known of its cost and risk ([options](../../../docs/product/story/options-and-choices.md#options))                                                         | Options are a label and a writer-facing intent                                  |
| A passage has a title and keeps what it was published with ([history](../../../docs/product/story/continuity-and-history.md#history))                                             | No title; no publication-time profile and settings on the passage               |
| The participant sees what the Storyteller is actually doing ([while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works)) | A coarse phase                                                                  |
| Live writing and daily steps stop a step with their own reason ([access and entitlements](../../../docs/product/policies/access-and-entitlements.md))                             | Entitlements has no runtime consumer                                            |
| Spoiler classification of Library documents ([what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see))                           | Not modelled                                                                    |
| The retry continues from the preparation already made ([continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story))                               | Retries open a new working set; the foundation split exists to approximate this |
| Read on, an ending (product target; roadmap scope differs, D2)                                                                                                                    | Not modelled                                                                    |

Evolving this code toward the product one patch at a time would keep every accidental mechanism and add the missing ones on top. The proposal instead fixes the **end state** first, as requirements, then as specification tests, and then builds the package to them, deleting whatever the requirements do not need.

## Sources read

The product pages for the story, the Storyteller and the experiences named in the candidate set; the [roadmap's first increment](../../../ROADMAP.md#current-direction--first-increment-of-storyhand); the system concerns for identity, data integrity, durability, financial integrity, privacy, security and capacity; the requirement sets of Stories, Usage, Entitlements, Agents, Models, Document Collections, Content Packages and story-play-web; the runtime views [starting a story](../../../docs/architecture/runtime/starting-a-story.md) and [continuing a story](../../../docs/architecture/runtime/continuing-a-story.md); the current Story Play set, README and tables as claims to check; the [generation-step design](https://github.com/DenisSkulovic/offscreen-rpg/blob/ec3f474089452d50f87eb65d5253837ffdcf5c98/work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/PROPOSAL.md) (SPG-D01).

## The target in one page

A story is a sequence of **passages**. Each passage after the first, except a prepared opening, is written by one **step**: the Storyteller's work from a base passage and the participant's choice. A step has one private **workspace** and one or more **attempts** (the first, then explicit retries). An attempt runs durably, makes guarded paid model calls, applies tool effects to the workspace and ends by submitting one proposal. Publishing that proposal commits the passage, its options and the Library changes as one new edition of the story's Library.

```text
start (Story Prompt) ──► opening step ──► passage 1 ──choose──► step ──► passage 2 ──► …
start (prepared)     ───────────────────► passage 1 (authored, same transaction, no money)

step:    admitted ─► attempt 1 ─► sealed ─► published
                        │
                        ├─► failed (every outcome known) ─► retry ─► attempt 2 (same workspace)
                        └─► held (an outcome unknown) ─► recovery resolves ─► failed | sealed
```

**Natural identities replace receipts.** A passage admits one continuation, so the passage is the idempotency scope of a choice: the same choice again returns the existing step; another choice is `already_chosen`; an older passage is `out_of_date`. A start is identified by the actor's client key (as Stories already does), and a retry by the failed attempt it names. No command receipt table and no canonical-intent comparison is needed.

**The shown maximum is the agreed maximum.** The story view carries the maximum the next step may draw. The command echoes it, and the server refuses with `maximum_changed` if its current maximum is higher. This meets "no separate cost confirmation; the maximum is shown with the control" without signed quotes, quote lifetimes or consent records.

**One admission path for every paid step.** Start, choose, read on and retry differ only in their base and option. Each runs one transaction that authorizes the participant, checks the story has no step in progress, checks `live_writing` and `daily_steps` through Entitlements, opens the Usage operation at the server's cap, and writes the step and attempt.

**The opening is one step.** The opening step establishes the Library's foundation and writes passage 1, published together. Its workspace survives retries, so a failed opening continues from its preparation.

### Responsibilities

| Unit                 | Gives Story Play                                                                                                                            | Unchanged?                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stories              | create the story with its first configuration and member; capture of a configuration revision; participation checks and their serialization | yes                                                                                                                                                       |
| Content Packages     | the prepared experience at an exact pin, with its documents and authored opening                                                            | yes                                                                                                                                                       |
| Document Collections | the story's Library: documents, exact versions, history, editions, managed publication; reference Libraries at pinned editions              | yes; spoiler classes are Story Play's, not Collections' ([DC not required](../../../packages/platform/document-collections/REQUIREMENTS.md#not-required)) |
| Storyteller          | the profile revision with its instructions and skill versions                                                                               | yes                                                                                                                                                       |
| Agents               | the turn loop, tool bindings, the workspace tools                                                                                           | yes                                                                                                                                                       |
| Models               | one bounded model step with supplier evidence                                                                                               | **changes** as SPG-D01 selected: prepared bounded native invocation and supplier-evidence qualification in Models                                         |
| Usage                | operations, reservations, one-send authorization, settlement, clearance                                                                     | **changes** as SPG-D01 selected: exact physical-attempt result clearance (SP-66) and replay-only reservation verification                                 |
| Entitlements         | `checkFeature`, `checkQuota`                                                                                                                | yes; Story Play becomes its first runtime consumer                                                                                                        |

### Package shape (proposed, internal)

```text
src/
  commands/      start, choose, retry: one admission transaction
  steps/         step and attempt states and their transitions
  writer/        orientation, tools, the guarded model-call lifecycle, Agents composition
  workspace/     per-step files and revisions
  publication/   publish a proposal; publish a prepared opening
  reads/         story view, story list, passages, one passage, Library as of a passage
  progress/      change notices and the subscription
  recovery/      the reconcile pass
  inspection/    development only
  content/       text storage (Text Versioning)
  workflows/ activities/   Temporal
  db/ schemas/
```

### What disappears, what stays

| Mechanism today                                                                                                     | Target                                                             | Reason                                                       |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------ |
| Signed quote tokens, quote lifetime, consent                                                                        | removed (D3)                                                       | replaced by the echoed maximum                               |
| Command receipts with canonical intent equality, erasure-proof free-text references                                 | removed (D3)                                                       | natural identities                                           |
| Foundation publication, automatic opening admission, blocked opening, opening-start command, combined affordability | removed (D1)                                                       | one opening step with a retained workspace                   |
| Development hold of the opening                                                                                     | removed (D1)                                                       | no separate opening to hold                                  |
| Retained private drafts across missions                                                                             | removed (D4)                                                       | plans live in the Library as spoiler-sensitive possibilities |
| Composition digest compatibility path for admissions frozen at `c359f5b92`                                          | removed (D5)                                                       | no persisted admission survives the schema replacement       |
| Per-call reservation, one-send authorization, settlement, recovery                                                  | rebuilt to the same guarantees, including SPG-D01's semantics      | required by financial integrity; D6                          |
| Temporal workflows and the reconcile pass                                                                           | kept as the mechanism, rewritten to the new states                 | ADR 0008                                                     |
| Text-versioned content storage, development inspection, progress notices                                            | kept, judged against the new tests; rewritten where they fail them | system requirements                                          |
| Live and scripted modes                                                                                             | kept                                                               | engineering environment                                      |

## Decisions for the owner

**D1. The opening is one step.** Recommended. The foundation and passage 1 publish together; a failed opening retries in the same workspace. Removes five mechanisms. **It also retires the development hold**, an intended developer capability of the current set (launch with the opening held after the foundation, to inspect it). Approving D1 approves that retirement; inspection of the opening step's workspace (SP-140) is what remains. Consequences:

- The opening needs a larger work allowance and cap than a continuation. Nothing has measured whether foundation work and passage 1 fit one turn; the execution policy (SP-197) sets the opening's limits separately, and the scripted and first live runs measure it.
- A retry after a work-limit failure continues from the saved workspace, so it does not redo the same work. If limits fail repeatedly, the story view names the reason class (SP-46), and the policy is the fix, not repeated retries.
- A refused start keeps nothing on the server (SP-19); the browser keeps the prompt.

Alternative: keep the two-mission start. It is worth keeping only if foundation work is expected to be so large that retrying the opening alone saves material money. Nothing measured says so.

**D2. Options, reading on and ending in the first increment.** The [roadmap](../../../ROADMAP.md#current-direction--first-increment-of-storyhand) says "between two and five distinct options … no automatic ending". The [product pages](../../../docs/product/story/options-and-choices.md#continuing-a-story) and the current Story Play and story-play-web sets also require reading on and an ending (not built).

- **A, recommended: the roadmap.** 2 to 5 options; no read-on; no ending. SP-25 and SP-26 move to held, with SPW-3 and SPW-41. Smallest increment; matches the owner's explicit scope.
- **B: the product target.** 0 to 5 options, read on when there are none, and an ending the Storyteller decides. About one more command and one more state across the stack.

**D3. Replace quotes, consent and receipts with the echoed maximum and natural identities.** Recommended. **This changes a system guarantee.** [Financial integrity](../../../docs/system/financial-integrity.md#required-behavior) says a fresh attempt after a resolved failure "is a new task with its own consent, quote and limit check". It would read "…its own agreed maximum and limit check", where the agreed maximum is the one the participant was shown and echoed (SP-32).

- What a signed quote also bound, and how the target keeps it: the payer is always the actor's own account (SP-31); the mode is fixed per story (SP-120); the route and price come from the server's policy at admission; and the cap never exceeds the echoed maximum (SP-32). A quote lifetime protected nothing beyond that.
- Replays are identified naturally and are looked up before any admission check (SP-22), so a lost response is never answered with a refusal that arose later.
- Receipts disappear, and so does an erasure gap: [privacy](../../../docs/system/privacy-and-data-lifecycle.md#erasure) lists "free text retained in request receipts" as unreached `(not built)`.
- Contracts rewritten: SPW-5 to SPW-13 (the browser's send-once record, kept as strong), API-31 and API-32 (operation identity in the path, replay answers), the runtime views. The new client contract is fixed before any browser work starts.

Alternative: keep signed quotes and consent records.

**D4. No retained private drafts.** Recommended. Nothing in the product requires drafts that outlive their step; [the product](../../../docs/product/storyteller/library-and-workbench.md#the-library) keeps possibilities in the Library, apart from facts. Alternative: keep them as a Story Play requirement, and the product should then say so.

**D5. Replace the persisted schema instead of migrating it.** Recommended. No release environment holds stories. Existing local development stories are dropped. One new migration drops the old Story Play tables and creates the new ones. Condition from [liabilities survive](../../../docs/system/financial-integrity.md#invariants): before the old tables are dropped in any database, every Usage operation that references a Story Play attempt there is settled or accounted, and no live operation is unresolved. A database where that cannot be shown is reset as a whole development database, Usage included, never partially. Alternative: migrate the tables, which keeps today's model alive through the whole rebuild.

**D6. Keep SPG-D01's ratified semantics, cancel its construction plan.** Recommended. SPG-D01 was ratified by the owner on 2026-12-09, so this needs an explicit owner decision. Its guarantees are written into the target as SP-65 to SP-69 and SP-115, and its Models and Usage interface changes carry over (see Responsibilities). Its dossier stays the binding design reference for those statements until construction lands. What is cancelled is SPG-01, the plan to rebuild today's modules. Overlap that carries over: TEMPORAL-OPS-01's sanitized settlement and lookup diagnostics, through the activity diagnostics (SP-182). Alternative: build SPG-01 first, then rebuild around it, which means constructing twice.

**Product gaps found (for the product owner):**

- No participant state exists for a platform-wide refusal ("the Storyteller is busy, try again shortly"), which the selected live restriction ([USG-50](../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior)) produces. The candidate names it `writer_busy`.
- The roadmap's option count and the product's options rule differ (D2).
- The waiting thresholds are still unresolved ([responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior)).

## Delivery

1. **Baseline.** Owner decisions D1 to D6. The accepted set replaces `packages/domain/story-play/REQUIREMENTS.md`. These are corrected in the same change: story-play-web (SPW-3, SPW-5 to SPW-13, SPW-32, SPW-41), Stories (the `finished` lifecycle under D2), the API (API-31, API-32), Models and Usage (the SPG-D01 interfaces), [financial integrity](../../../docs/system/financial-integrity.md#required-behavior) (D3), and the runtime views.
2. **Specification tests.** A test strategy maps every statement to its levels: unit, integration on PostgreSQL, durable with Temporal and the scripted transport, the API journey, and the browser scenarios [one-word story](../../../docs/product/scenarios/one-word-story.md), [prepared play](../../../docs/product/scenarios/prepared-play.md) and [long callback](../../../docs/product/scenarios/long-callback.md) (scripted). The tests are written against the new public surface and fail.
3. **Construction.** This runs as an epic on one integration branch: schema replacement, commands and admission, the writer and the model-call lifecycle, publication and reads, recovery, inspection, then the consumers (API, Worker, web). Old code is deleted in the same issue that replaces it. For each existing module, the test strategy records keep or rewrite, judged by the new specification tests plus a source review. Passing tests alone does not justify keeping a module. Existing real-Usage custody tests and durable recovery tests are retired only once their successors pass ([retiring code and its tests](../../../.agents/rules/verification.md#retiring-code-and-its-tests)). The epic is accepted on the scripted browser journey. Live funded play needs its own owner permission.

## Repository footprint (estimate, at `9037f4803`)

| Area                                                                               | Today                   | Change                                                            |
| ---------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------- |
| `packages/domain/story-play/src`                                                   | 139 files, 24,997 lines | rewritten; expected substantially smaller (no estimate committed) |
| `packages/domain/story-play/test`                                                  | 95 files, 15,062 lines  | replaced by specification tests per ID                            |
| `packages/foundation/db/migrations`                                                | 22 migrations           | one new migration (D5)                                            |
| API story-play, dev-stories, story-archive modules, runtime bootstrap; Worker role | 1,873 lines             | adapted to the new surface                                        |
| web packages `stories`, `story-play`, `story-workbench`, `library`                 | 7,261 lines             | adapted (quote and receipt removal, new states)                   |
| Requirement sets: Story Play, story-play-web, Stories, API; runtime views          | documentation           | rewritten in place at baseline                                    |
| `work/open/story-play-generation-step/`                                            | open design and plan    | closed into this proposal (D6)                                    |

## Review 01 disposition

| Finding                                                                 | Disposition                                                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| D3 contradicts financial integrity (High)                               | D3 now names the system change as part of the owner decision                                                        |
| Models and Usage marked unchanged (High)                                | Marked as changing per SPG-D01; SP-66 states the per-attempt result clearance                                       |
| Replays can be refused by later checks (High)                           | SP-22: identity lookup before every admission check, for start, choose and retry                                    |
| No read for a lost start (High)                                         | SP-18: start state by client key                                                                                    |
| SPG-D01 guarantees not carried; ratified plan cancelled silently (High) | SP-65 to SP-69, SP-115; D6 is an explicit owner decision; TEMPORAL-OPS-01 overlap carried                           |
| Code-only or uncited statements (Medium)                                | Sources cited for SP-101, SP-111, SP-142, SP-165, SP-181, SP-182; policy values labelled as proposed bounds         |
| Restated owner rules (Medium)                                           | SP-34 to SP-36 now link Entitlements and Usage and keep only the mapping; SP-58 keeps Story Play's composition duty |
| SP-16 compares intent after all (Medium)                                | Delegated to Stories' creation idempotency                                                                          |
| Library read has no spoiler gate (Medium)                               | SP-96 withholds spoiler-sensitive versions                                                                          |
| Story view before passage 1; failed opening in the list (Medium)        | SP-89, SP-97                                                                                                        |
| Own-data export and deletion parked (Medium)                            | Listed as held with its owner                                                                                       |
| Failures are free and daily steps not stated (Medium)                   | SP-45                                                                                                               |
| Refused start loses the prompt (Medium)                                 | SP-19; D1 consequences                                                                                              |
| Opening may not fit one turn; repeated limit failures (D1)              | D1 consequences; SP-46; separate opening policy                                                                     |
| Development hold retired without explicit ask (D1)                      | Named in D1's decision text                                                                                         |
| Lower maximum accepted silently (D3)                                    | SP-32 states it                                                                                                     |
| Schema drop and Usage liabilities (Medium)                              | D5 condition                                                                                                        |
| Retirement of tests; moving client contract (Medium)                    | Delivery step 3                                                                                                     |
| Option cost-and-risk text is not verifiable by Story Play (Low)         | Stays a Storyteller quality criterion; judged by Storyteller evaluation, not a Story Play test                      |
