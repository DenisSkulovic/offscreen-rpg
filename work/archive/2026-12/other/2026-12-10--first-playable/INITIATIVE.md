# First playable | initiative

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**Current standing (2026-12-06):** six design proposals, each with one current candidate, coordinated centrally by Claude Code under the owner assignment of 2026-12-06.

- All six candidates and the shared contracts are independently defended, counterpart-accepted and baseline-approved by the owner 2026-12-06 at `7aa286d42` (scope: design, promotion into the specifications and implementation planning).
- The [implementation epic](implementation/EPIC.md) holds the issues W6-07 to W6-11.
- No production code, provider call, Worker activation, deployment or selection change is authorized.
- Shared cross-proposal contracts, owner decisions, convergence status and proof live in [CONVERGENCE](CONVERGENCE.md).
- Independent reviews are kept as evidence in [reviews](reviews/2026-12-06-independent-review.md).

**History:** the 2026-12-05 preparation material is kept in Git: the [journey walkthrough](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/committee/first-playable/JOURNEY.md), the [coverage map](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/committee/first-playable/COVERAGE.md) and the [launch prompts](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/committee/first-playable/LAUNCH-PROMPTS.md). The current candidates replace it.

## 1. Owner direction (extracted, preserved)

- The next design wave is driven by the **complete first-story browser journey** (sign-in → Home → create with prompt, profile, optional template/references → initialization with progress → ready → explicit Start in development → observe writer → read and choose → later missions → leave/return without loss or duplication), positive and negative paths.
- Build a **functional, highly transparent Dev UI** before polished game presentation. Functional and verbose, not visually polished; no game aesthetic, animation system or RPG mechanics in this wave.
- Preserve all existing product requirements. Reconcile the single-launch preference with the explicit initialization/Start development flow **without imposing an extra mandatory launch action on production UX**.
- Six design responsibility areas (not predetermined packages): First Story Experience; Starter Content and Profiles; Durable Writer and Funded Execution; Live Writer Progress; Developer Story Workbench; Product Library (reuse PLIB-D01). Merge small tightly coupled investigations where justified.
- Stack: Next.js App Router, React, shadcn/Base UI, Tailwind, TanStack Query when needed; NestJS stays the API host; no second backend inside Next.
- Dev inspection is separate authorized access, not an ordinary story-owner privacy bypass; no dependence on hidden chain-of-thought.
- Preserve financial, authorization, privacy, exact publication, creative-corpus and recovery guarantees. Existing held gates stay binding.

## 2. Design proposals

| ID       | Design                              | Current candidate                                                                        | Main open gate                                                 |
| -------- | ----------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| FSX-D01  | First Story Experience              | [candidate](first-story-experience/E2-CANDIDATE.md)                                      | CF-8 canon reconciliation; browser proof                       |
| SCP-D01  | Starter Content and Profiles        | [candidate](starter-content/E2-CANDIDATE.md) · [catalogue](starter-content/CATALOGUE.md) | name-collision search                                          |
| DUR-D01  | Durable Writer and Funded Execution | [candidate](durable-agent-execution/E2-CANDIDATE.md)                                     | lane concurrency and operator runbook before funded activation |
| LWP-D01  | Live Writer Progress                | [candidate](live-writer-progress/E2-CANDIDATE.md)                                        | exact-pin AI SDK proof before paid streaming                   |
| DWB-D01  | Developer Story Workbench           | [candidate](story-workbench/E2-CANDIDATE.md)                                             | browser and native proof                                       |
| PLIB-D01 | Product Library (first-story slice) | [candidate](product-library/E2-CANDIDATE.md)                                             | Collections exact read pair (WVW-08 T05a); native proof        |

Merges considered and rejected:

- FSX + DWB: different audiences and authority; the dev surface must not leak into player routes.
- SCP into FSX: content provenance and publication belong to the Storyteller and content owners.
- LWP into DUR: delivery is a separate contract, and preview is non-durable.

## 3. Ownership and coordination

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

## 4. Owner direction decisions

| ID   | Decision                                                                                                   | State                                                                |
| ---- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| D-1  | Separate initialization and opening missions; production auto-advances; development can pause              | owner direction 2026-12-05                                           |
| D-1b | Sequential reservations; combined affordability at Begin; initialization funds released before the opening | owner direction 2026-12-05                                           |
| D-2  | Developer inspection authority                                                                             | owner direction OD-W6-3, 2026-12-06                                  |
| D-3  | Product-path funding separate from diagnostic budgets; no invented credits                                 | owner direction 2026-12-05; POC funding mode OD-W6-6                 |
| D-4  | Scripted transport behind genuine boundaries                                                               | owner direction 2026-12-05                                           |
| D-5  | Home Continue                                                                                              | canonical product rule kept (CONVERGENCE §8)                         |
| D-6  | Optional, preselected profile choice at creation                                                           | owner direction                                                      |
| D-7  | Authored opening without AI; the dev hold applies to creative initialization                               | owner direction 2026-12-05; catalogue review OD-W6-9 done (review D) |

The decisions still open are listed in [CONVERGENCE §8](CONVERGENCE.md#8-owner-decisions).

## 5. Sequencing

- Wave V provider-free construction continues under its own commissions.
- WVW-07/08/09 carry the provider-free part of the shared contracts (CONVERGENCE §7). Their body work waits for WVW-10 (text storage, commissioned 2026-12-06) to join, then for owner acceptance and commission.
- Real funded execution (Wave V step 5) also waits for DUR ratification and separate Usage, Worker, provider-call and native permissions.
- Prefer vertical slices once the contracts a slice depends on are settled.
