# Wave VI | First playable development experience: design preparation

**Standing:** owner direction 2026-12-05, central preparation at `main` `6bec7e47f` (tree clean; other checkouts' dirty paths unobserved). **Prepared, not launched.** No dossier here is launched, frozen, defended, ratified or commissioned; each needs its own owner launch. No production code, provider call, Worker activation, deployment, queue change or construction dispatch is authorized by this preparation. Wave V ratification (E2 candidate, `5a11570e9`) and the planned WVW batch (`6bec7e47f`, PLANNED, not commissioned) are unchanged.

**Role of this record:** central coordination lays the foundations (what each design must cover, its owners, inputs, dependencies and open decisions). It does **not** design. Example contracts, state names, screens and the central hypotheses on decisions are starting points the dedicated designers own; they are not ratified as a batch. Owner direction (2026-12-05): the designs are handed to dedicated design chats (ChatGPT) from here; the client for each launch is the owner's choice.

**Files:** [JOURNEY](JOURNEY.md) (central walkthrough with real-shaped data) · [COVERAGE](COVERAGE.md) (per-step map, construction feedback) · [LAUNCH-PROMPTS](LAUNCH-PROMPTS.md).

## 1. Owner direction (extracted, preserved)

- The next design wave is driven by the **complete first-story browser journey** (sign-in → Home → create with prompt, profile, optional template/references → initialization with progress → ready → explicit Start in development → observe writer → read and choose → later missions → leave/return without loss or duplication), positive and negative paths.
- Build a **functional, highly transparent Dev UI** before polished game presentation. Functional and verbose, not visually polished; no game aesthetic, animation system or RPG mechanics in this wave.
- Preserve all existing product requirements. Reconcile the single-launch preference with the explicit initialization/Start development flow **without imposing an extra mandatory launch action on production UX**.
- Six design responsibility areas (not predetermined packages): First Story Experience; Starter Content and Profiles; Durable Writer and Funded Execution; Live Writer Progress; Developer Story Workbench; Product Library (reuse PLIB-D01). Merge small tightly coupled investigations where justified.
- Stack: Next.js App Router, React, shadcn/Base UI, Tailwind, TanStack Query when needed; NestJS stays the API host; no second backend inside Next.
- Dev inspection is separate authorized access, not an ordinary story-owner privacy bypass; no dependence on hidden chain-of-thought.
- Preserve financial, authorization, privacy, exact publication, creative-corpus and recovery guarantees. Existing held gates stay binding.

## 2. Recommended design batch

| ID | Design | Record | Placement direction (no new package presumed) | Merge decision |
| --- | --- | --- | --- | --- |
| **FSX-D01** | First Story Experience | [open/first-story-experience](../../open/first-story-experience/README.md) (new, prepared) | web feature package(s) under `packages/web/`, Nest modules in `apps/api` composing Stories/Story Play/Storyteller | Owns player screens + HTTP contracts + client/server state for all 14 steps |
| **SCP-D01** | Starter Content and Profiles | [open/starter-content](../../open/starter-content/README.md) (new, prepared) | extends `domain/storyteller` (built-ins, publisher), `domain/content-packages` and `content/`; Stories captures provenance | Small; recommend the STO-D01 designer owns it as a continuation |
| **DUR-D01** | Durable Writer and Funded Execution | [backlog/durable-agent-execution](../../backlog/durable-agent-execution/README.md) (reactivation prepared) | `domain/story-play` workflows/activities, `apps/worker` host, Usage seam C, Models production generation | **Merges** durable execution with funded dispatch: one first consumer, one lifecycle; splitting would duplicate the admission/fence analysis |
| **LWP-D01** | Live Writer Progress | [backlog/agent-streaming](../../backlog/agent-streaming/README.md) (reactivation prepared) | Story Play progress records, `apps/api` SSE, LWP-selected cross-process delivery | Separate from DWB: it also serves the ordinary player progress tier |
| **DWB-D01** | Developer Story Workbench | [open/story-workbench](../../open/story-workbench/README.md) (new, prepared) | web feature package + inspection reads in Story Play; dev capability with AUTHZ | May share a designer with LWP; distinct records because authorization and UI differ |
| **PLIB-D01** | Product Library (first-story slice) | [open/product-library](../../open/product-library/README.md) (existing, priorities added) | web feature packages over Document Collections | Not a prerequisite beyond the reference-selection and archive-reading seams |

**Active design tracks (refined after review, §8):** four tracks plus the continuing Library investigation, rather than six designers converging at once.

| Track | Designs | Nature |
| --- | --- | --- |
| Product experience | FSX-D01 | creative and architectural |
| Creative catalogue | SCP-D01 | creative, editorial and technical |
| Real execution | DUR-D01 | heavily technical |
| Developer visibility | LWP-D01 + DWB-D01, **one designer for the first evolution**, separate records and responsibilities | joint technical and UX |
| Existing Library investigation | PLIB-D01 | continues under its existing owner |

Considered and rejected merges: FSX + DWB (different audiences and authority; the dev surface must not leak into player routes); SCP into FSX (content provenance and publication belong to STO/content owners); LWP into DUR (delivery and event model are a separate contract with a non-durable preview class).

## 3. Ownership and coordination graph

```mermaid
graph TD
  C[Central: this committee — journey, cross-design decisions] --> FSX & SCP & DUR & LWP & DWB & PLIB
  FSX -->|consumes ops| CAM[CAM: Stories + Story Play]
  FSX -->|catalogue reads| SCP
  FSX -->|reference selection, archive browse| PLIB
  FSX -->|player progress tier| LWP
  FSX -->|quote and consent UX| DUR
  FSX --> UI[UI-D01 conventions]
  SCP --> STO[STO: profiles, skills, publisher]
  SCP --> CP[content-packages]
  DUR --> FND[FND: Agents, Models, Worker]
  DUR --> USG[Usage seam C, T0/T1/T2] & ENT[Entitlements]
  DUR --> CAM
  LWP -->|progress source| DUR
  LWP --> CAM
  DWB -->|event stream + snapshot| LWP
  DWB -->|inspection reads| CAM & WSPc[Story Play working custody]
  DWB -->|dev grant| AUTHZ[AUTHZ-D02 / security boundaries]
  PLIB --> LIB[Document Collections] & AUTHZ
```

**Rules:** each designer edits only its own dossier; shared catalog and canonical-contract edits belong to central custody. Counterpart offers record exact revisions; nothing is accepted unilaterally. Material cross-design tradeoffs go to the owner with a visual briefing. Existing CAM/STO/LIB/WSP/FND/AUTHZ owners remain authoritative for their ratified Wave V scope; Wave VI designs consume, and raise gaps as offers.

## 4. Concurrency with Wave V construction

| Design | Can run now, alongside WVW construction? | Must converge before |
| --- | --- | --- |
| FSX-D01 | Yes | CF-1/CF-2 answers before WVW-04/WVW-07 dispatch; HTTP freeze after CAM confirms read surfaces |
| SCP-D01 | Yes | Built-in publisher Change after WVW-03 joins |
| DUR-D01 | Yes (it is the step-5 design) | step 5 construction; Usage seam C acceptance; separate Worker and paid-call authorizations |
| LWP-D01 | Yes | CF-4 before WVW-08 writer composition freezes |
| DWB-D01 | Yes; freeze its event consumption after LWP's event model | CF-5 before working-file cleanup is built |
| PLIB-D01 slice | Yes | LIB adoption API shape (WVW-01) |

Nothing in this wave blocks WVW-01, -02, -03, -05 or -06.

## 5. Indispensable owner decisions

All remain **open owner decisions**. The two recommendation columns are inputs, not dispositions.

| ID | Decision | Options | Initial central hypothesis | Independent review (ChatGPT, 2026-12-05) |
| --- | --- | --- | --- | --- |
| D-1 | How creative initialization relates to the single launch | (a) one launch: an initialization mission then an opening-scene mission, with a durable initialized story between them; production auto-continues; dev may hold. (b) initialization and opening published together, no checkpoint. (c) two independent admissions, production auto-admitting the second | (a); lifecycle identity open (CF-1) | Strongly supports separating initialization (a meaningful creative operation) from opening; production auto-continues; preserve the dev hold; leave open whether ordinary players may later prepare now and start later |
| D-1b | Funding during a dev hold | (a) bounded hold, remainder released, Start re-quotes. (b) reservation persists until Start | (a) | Refine: settle initialization, release unused reservation when safe, obtain valid funding for the opening on Start (CF-11) |
| D-2 | Dev capability grant | (a) non-production server-config allowlist of verified user IDs, audited. (b) persisted AUTHZ grant. (c) any story owner (excluded by owner direction) | (a) | Agree, with explicit story scope and audited sensitive access |
| D-3 | Who pays for development stories | ordinary allowance vs internal diagnostic budget ([ai-engineering](../../../../docs/product/admin/ai-engineering-and-investigation.md)) | ordinary allowance first | Refine: ordinary allowance for real product-path testing, diagnostic budget for sandbox execution; keep the two ledgers distinct |
| D-4 | Provider-free development environment | (a) none. (b) isolated non-production deterministic/scripted provider | raised, not adopted (changes WVW PD-2) | Approve direction: provider-free behind the genuine application boundary in a disposable non-production environment; no alternate authorization, publication or financial path |
| D-5 | Home "Continue" | canonical PX-D01 (no tracked last-played) vs per-member recency | per-member recency | Agree: on meaningful explicit play entry or accepted interaction |
| D-6 | Profile selection at creation | canon "no profile picker" vs optional selector with default | optional preselected control | Agree: never a mandatory wizard |
| D-7 | First starter catalogue | templates only vs also one prepared experience | templates + default and few built-in profiles + craft skills | Expand: small, deliberately diverse original catalogue, including one prepared experience if its contract can be realized (see SCP-D01) |

## 6. Actual blockers (not design questions)

- No story source exists; WVW-01..09 are PLANNED and await independent packet review and commission (OD-1, OD-2 open).
- Real writer execution is held: Usage seam C and CAM-Q6, FND native, Worker activation and paid-call authorization are each separate owner gates.
- No developer/staff capability exists in source; D-2 must be decided before the workbench can be authorized.
- The existing world/start fixture content is not shippable starter content (commercial setting names).

## 7. Launch order and sequencing (recommended, not authorization)

Launch the four tracks together and continue PLIB. CF-1, CF-2, CF-5 and CF-11 are investigated first, because they can force WVW packet changes or block contracts.

| Stage | Work |
| --- | --- |
| Now | Independent WVW packet review; Wave VI investigations; resolve launch identity, initialization lifecycle and retention early |
| Next | Wave V provider-free construction WVW-01, -02, -03, -05, -06 (after their own review, dependencies, decisions and commission) |
| Converge | Story and writer lifecycle WVW-04, -07, -08, -09 with settled cross-wave contracts; provider-free joint qualification |
| Integrate | First playable browser experience: Home, creation, development execution, observation, published scene, choice, recovery |
| Qualify | Real funded Storyteller under separate Usage, Worker, provider-call and native permissions and proof |

**Vertical slices over complete paper designs:** Wave VI designs need not all finish before browser work starts. Once the contracts a slice depends on are settled, connect real vertical slices (for example a Home screen reading genuine story resources) and let reality inform the designs.

## 8. Independent review disposition (2026-12-05)

ChatGPT reviewed `8694e7ba4` read-only and accepted the preparation as the starting point for the investigations, not as ratified contracts or decisions. Dispositions applied here:

| Finding | Disposition |
| --- | --- |
| H1 lost-response recovery recommended resubmitting the launch | **Corrected** (JOURNEY step 7, step 14): one status read by the same launch identity, explicit Check status, never resubmission; server idempotency still required |
| H2 initialization checkpoint needs a real lifecycle design | **Corrected** (JOURNEY §1, CF-1): admission, attempt, publication and funding identity open for CAM + DUR + FSX |
| H3 funding and dev Start example incomplete | **Corrected** (JOURNEY step 10, CF-11): placeholder body, open questions assigned to DUR + FSX |
| H4 post-settlement inspection vs working-file cleanup | **Sharpened** (CF-5): explicit bounded diagnostic retention policy, owner approval |
| M1 idempotency absence overstated | **Corrected** (CF-2): WVW-04 T02 `story_receipt` replay acknowledged; remaining gaps named |
| M2 progress persistence may duplicate evidence | **Corrected** (CF-4): inventory existing evidence first; no second event system presumed |
| Commit omitted the backlog, PLIB and catalog edits | **Confirmed and fixed** in the correction commit (a local stash/pop unstaged them before `8694e7ba4`) |
| Four tracks; LWP + DWB one designer | **Adopted** as the recommended organization (§2) |
| Creative weakness of SCP | **Adopted** as an investigation mandate in [SCP-D01](../../open/starter-content/README.md) |
| Vertical slices; sequencing | **Recorded** (§7) |

## 9. Central convergence (2026-12-06)

Claude Code (Opus) is the assigned central design coordinator. The authoritative convergence table, shared contracts, proposed WVW packet amendments and batched owner decisions are in [CONVERGENCE](CONVERGENCE.md). Each dossier has an E2 consolidated candidate.
