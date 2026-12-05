# Wave VI | First playable development experience: design preparation

**Standing:** owner direction 2026-12-05, central preparation at `main` `6bec7e47f` (tree clean; other checkouts' dirty paths unobserved). **Prepared, not launched.** No dossier here is launched, frozen, defended, ratified or commissioned; each needs its own owner launch. No production code, provider call, Worker activation, deployment, queue change or construction dispatch is authorized by this preparation. Wave V ratification (E2 candidate, `5a11570e9`) and the planned WVW batch (`6bec7e47f`, PLANNED, not commissioned) are unchanged.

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

| ID | Decision | Options | Central recommendation |
| --- | --- | --- | --- |
| D-1 | How initialization relates to the single launch | (a) one launch, two logical phases, durable `initialized` checkpoint with a committed non-playable foundation edition; production auto-continues; dev may hold. (b) initialization and opening published together, no checkpoint (dev Start impossible without a special mode). (c) two independent admissions with production auto-admitting the second | **(a)**: keeps one durable launch and Open-first-scene navigation, gives crash recovery without regenerating initialization, and makes the dev hold a policy flag rather than a second production gate |
| D-1b | Funding while a dev hold waits | (a) launch reservation covers both phases and a hold expires after a bounded time, releasing the remainder; Start re-quotes. (b) reservation persists until Start | (a), bounded hold; DUR confirms with Usage |
| D-2 | Dev capability grant | (a) server-config allowlist of user IDs, non-production deployments only, every inspection read audited. (b) a persisted role/grant in AUTHZ. (c) any story owner | (a) for the first slice, with AUTHZ owning the boundary; (c) is excluded by the owner's direction |
| D-3 | Who pays for development stories | ordinary user allowance through Usage vs an internal diagnostic budget ([ai-engineering](../../../../docs/product/admin/ai-engineering-and-investigation.md)) | ordinary allowance first, so the real product path is exercised; diagnostic budget later |
| D-4 | A non-production deterministic model route for UI development without spend | (a) none: dev UI runs only against real funded execution. (b) dev-only scripted/replay route in non-production deployments | Owner choice. (b) would change PD-2 ("scripted model, tests only"), so it is raised, not adopted |
| D-5 | Home "Continue" rule | canonical PX-D01 (no tracked last-played) vs STORIES-DIRECTION per-member recency | per-member recency on explicit enter-play/accepted choice; amend canon at FSX ratification |
| D-6 | Profile selection at creation | canon says "no profile picker"; owner asks for selection with a built-in default | optional preselected control, never blocking; canon amended at FSX ratification |
| D-7 | First starter catalogue contents | prompt templates only vs also one prepared experience | templates + default and a few built-in profiles + built-in craft skills; prepared experiences stay required and SCP decides whether one fits the first slice |

## 6. Actual blockers (not design questions)

- No story source exists; WVW-01..09 are PLANNED and await independent packet review and commission (OD-1, OD-2 open).
- Real writer execution is held: Usage seam C and CAM-Q6, FND native, Worker activation and paid-call authorization are each separate owner gates.
- No developer/staff capability exists in source; D-2 must be decided before the workbench can be authorized.
- The existing world/start fixture content is not shippable starter content (commercial setting names).

## 7. Launch order (recommended)

Launch FSX, SCP, DUR and LWP together; launch DWB together with or right after LWP; extend PLIB with the first-story slice when its designer is assigned. Central answers CF-1/CF-2 with the owner first, because they are the only items that can force WVW packet changes.
