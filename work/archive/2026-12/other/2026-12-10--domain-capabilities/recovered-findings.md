# Wave V | Findings recovered from the reverted central-ownership session

**Standing:** central handoff record, 2026-12-05, at `main` `d8b9b9939`. On 2026-12-05 a Claude Code session took central ownership of the Wave V designs and made ten commits (`f1c68148d..76fcfedfc`). The owner rejected that work because it reduced the product architecture and cut planned features, and it was reverted in `d8b9b9939`. The owner then directed that the genuinely valuable mechanisms be carried forward into the restored designs.

**What this record is, and is not:**

- It recovers **mechanisms as inputs for the dedicated designers to evaluate** against the actual product vision. Each designer decides how, and whether, a mechanism fits their design.
- It is not a decision, a freeze or a design change. It reinstates no reverted document, and it removes, defers or narrows no existing requirement or feature.
- Historical sources stay reachable at commit `76fcfedfc`: `work/designs/committee/domain-wave-v/portfolio-convergence.md`, `.../first-playable-review-01.md`, `work/designs/open/campaign/E1-FIRST-PLAYABLE.md`, `work/designs/open/storyteller/E1-PROFILES.md`, `work/designs/open/foundation-integration/FIRST-CONSUMER.md`, `work/designs/open/library/E1-MANAGED.md`. Extract individual findings from them; do not restore whole documents.

## 1. Genuine owner decisions (recorded 2026-12-05)

| ID  | Decision                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------- |
| O1  | Public access is **live**, not a separately published snapshot. Public access never permits editing   |
| O2  | **Try again retries the same choice.** Players cannot reroll the story by choosing a different option |
| O3  | **Per-document sharing comes later.** Whole-collection sharing is enough at first                     |

**Open owner question:** if a story has adopted a shared Storyteller revision and the source profile is later unshared, can the story keep using that exact revision? Continued use is favored, but **not ratified**. It would amend AUTHZ-D01, which the owner ratified on 2026-12-04, so it needs an explicit owner decision.

## 2. Recovered mechanisms and assignments

### 2.1 Story Play: one decision, several execution attempts (Story Play, FND-D01)

- One admitted player decision can have several explicitly authorized **attempts**, and at most one publication. Example: _enter the castle_ → attempt 1 failed → attempt 2 failed → attempt 3 published.
- Safeguards:
  - A superseded attempt **loses authority before** another starts. Fence it first; every effect (financial step, seal, publish) rechecks that its attempt is still live, inside the same transaction as the effect.
  - An **uncertain financial outcome blocks** another paid attempt until it is resolved.
  - A successfully prepared (sealed) result is **recovered and published without regenerating** it, and every non-terminal attempt state has a background driver.
  - Recovery does **not depend on the browser** remaining open.
  - Additional spending requires **explicit authorization bound to the displayed maximum**.
- None of this depends on how many model calls or steps the writer uses. It applies to the real multi-step, document-oriented writer.

### 2.2 Shared collaboration semantics (Collaborative Access, with LIB, STO and Stories)

| Capability               | Owner | Editor | Reader |
| ------------------------ | ----- | ------ | ------ |
| Read                     | ✓     | ✓      | ✓      |
| Use in own story         | ✓     | ✓      | ✓      |
| Make an independent copy | ✓     | ✓      | ✓      |
| Edit the original        | ✓     | ✓      |        |
| Manage sharing           | ✓     |        |        |
| Manage ownership         | ✓     |        |        |

- For Stories, **gameplay participation is a separate capability**. Reading or administering a story does not authorize acting for another player.
- Candidates to examine together:
  - several equal owners, with at least one owner always present;
  - **history floors**: live public access, or a new grant, does not automatically expose earlier private history;
  - consistent revocation behavior.
- No generic IAM framework. Each resource owner enforces the shared vocabulary.

### 2.3 Story-owned knowledge vs. external references (LIB-D01, Story Play, WSP-D01)

- **Story-owned knowledge:** manuscript, character records, relationships, locations, lore and retained writer notes. It is the story's persistent, historical state, kept in the story's **versioned (managed) collection** as **multiple independently maintained documents**, with exact collection editions and **atomic publication of selected changes**.
- **External knowledge:** attached world collections, books, reference documents and other independently governed resources. Future access to them depends on current permission.
- Candidate direction: content already admitted into the story remains available after a reference source is unshared, subject to an explicit disclosure and reuse policy.
- The **desk / Workspace is a working environment, not the authoritative store.** Only exactly selected artifacts are published into the story's collection.
- Each publication preserves the writer's knowledge as of that checkpoint, so history and later forks reconstruct exactly.

### 2.4 Storyteller profiles (STO-D01)

These mechanisms are retained:

- built-in personas authored as Markdown files in Git;
- explicit, idempotent publication of built-ins by an operator command;
- no startup seeding and no per-story copies;
- one persistence model for built-ins and custom profiles;
- an exact profile revision pinned to a story;
- profile metadata versioned together with the creative instructions;
- independent clones that record their provenance;
- profile instructions can never grant tools, permissions or spending authority.

Candidate: use the existing Text Versioning foundation directly rather than forcing each Storyteller into a single-document collection.

### 2.5 Foundation integration (FND-D01)

| Finding                                                                                                           | Direction                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The Agents context caps are too small (for example `missionInputBytes` 2 KiB, and `resolveCaps` only lowers caps) | Support real document-oriented workloads through a trusted, code-owned ceiling                                |
| Size admission must use the real serialized representation; hand arithmetic missed Agents' nested JSON escaping   | Measure with Agents' own assembly function; refuse before consuming a decision slot                           |
| Private narrative text must stay out of Temporal history, including failure payloads                              | Reference-only durable payloads, failures that carry a code only, and a sentinel scan of decoded history      |
| Financial steps need fresh execution authority                                                                    | Bind them to the live attempt through a liveness check that holds a row lock until the financial step commits |
| A lost acknowledgement must not duplicate an effect                                                               | Recover through exact durable receipts and readback                                                           |
| Generic packages must not import Story Play                                                                       | Narrow trusted ports injected by the consumer                                                                 |

**Not inherited:** the mandatory single-step writer, the 200k-token context-window requirement, the 48k output allowance, and dropping per-step durability. Investigate durability, sizing and recovery for the **actual multi-step writer**.

### 2.6 Transaction coordination (DOM-D01, central coordination)

- Consistent global lock ordering:
  1. finance, never acquired while holding a domain lock;
  2. the story root;
  3. members and configuration;
  4. profile roots, in UUID order;
  5. collection roots, in UUID order;
  6. Story Play operation and publication rows;
  7. workspace roots.
- Cross-owner atomicity through owner-exported, SQL-only functions inside one native transaction opened by the coordinating owner.
- Generation, object preparation, provider calls and Temporal starts happen outside SQL transactions.

### 2.7 Retrieval (Retrieval investigation)

- Compare against a PostgreSQL lexical (full-text) baseline before adopting any external search engine.
- Results are exact, authorized source references: document, version and UTF-16 range.

## 3. Assignment matrix

| Designer                                                                                     | Material to incorporate                                                                                                 |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| LIB-D01                                                                                      | §2.2 collaboration semantics; §2.3 managed story collections and atomic edition publication                             |
| WSP-D01                                                                                      | §2.3 separation of working material from authoritative knowledge; exact selected artifacts                              |
| STO-D01                                                                                      | §2.4 built-in publication, profile persistence, cloning and historical identity; §1 open question                       |
| Stories (CAM-D01 custody)                                                                    | Membership, configuration, sharing and profile selection; participation as a separate capability (§2.2)                 |
| Story Play (CAM-D01 custody)                                                                 | §2.1 decisions and attempts, recovery; writer composition; persistent desk (§2.3)                                       |
| FND-D01                                                                                      | §2.1 financial fencing; §2.5 privacy, realistic context sizing, durable execution for the multi-step writer             |
| Retrieval (new, [RET-D01](retrieval/PROPOSAL.md))                                            | §2.7                                                                                                                    |
| Collaborative Access (new, [AUTHZ-D02](collaborative-access/PROPOSAL.md))                    | §2.2 roles, public visibility, history floors, revocation and reuse; §1 open question as a proposed AUTHZ-D01 amendment |
| Product Library (new, [PLIB-D01](../2026-12-10--first-playable/product-library/PROPOSAL.md)) | User-facing collection management, discovery and reuse over Document Collections                                        |
| DOM-D01 / central coordination                                                               | §2.6 package map, transaction ordering, backlog activation conditions, owner decisions                                  |

Designer assignment for the three new investigations is pending the owner.

## 4. Explicitly rejected material (do not reintroduce)

- One notes file as the writer's entire knowledge system.
- Removing Document Collections from the intended writer architecture.
- Mandatory single-call generation.
- Deferring ordinary document tools merely to minimize construction.
- Treating a plumbing demonstration as the complete playable product.
- Changing approved requirements through technical review findings. A reviewer's simplicity argument is a question for the owner, not a disposition.
