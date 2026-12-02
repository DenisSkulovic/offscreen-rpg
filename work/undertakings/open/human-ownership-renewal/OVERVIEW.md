# Human Ownership Renewal | the big picture

**Checked:** 2026-12-02 · **Outcome target:** `main` · **Evidence baseline:** [`2ac2a57d5875113c6fbc5b4ab04d1752c5675866`](https://github.com/DenisSkulovic/offscreen-rpg/commit/2ac2a57d5875113c6fbc5b4ab04d1752c5675866) · **Evidence limit:** published source/policy and owner-reported three-file prototype; no independent local inspection, final plugin, migration or runtime verification. [Programme and Design map](UNDERTAKING.md).

## Why

The owner wants to read, understand and maintain the platform personally. Dense AI-authored code slows down even the first reading. Make the source visually consistent first, then use Cursor Composer for meaningful narration and bounded local readability improvements across the maintained tree.

## Rough progress

Updated judgment of engineering effort and integration risk, not measured code coverage or a schedule. Uncertainty remains approximately ±20 percentage points before full inventory and final pipeline proof. Prototype reduces tooling uncertainty; none of the new migration or module sweep is demonstrated.

| Track | Complete | Remaining | Why / progress |
| --- | ---: | ---: | --- |
| Standards and automated tooling | ~40% | ~60% | `■■■■■■■■□□□□□□□□□□□□` Three source specimens and negative padding prototype reported PASS; proposed D01 candidate, final plugin and full pipeline unproved |
| Mechanical migration | 0% | 100% | `□□□□□□□□□□□□□□□□□□□□` Prototype only; final eligible inventory and branch convergence not verified |
| Module renewal and human navigation | 0% | 100% | `□□□□□□□□□□□□□□□□□□□□` Existing craft policy is useful but no new sweep or module acceptance |
| **Overall** | **~10%** | **~90%** | `■■□□□□□□□□□□□□□□□□□□` Rough weights 30/20/50; weighted 12%, rounded to 10%. Prototype reduced uncertainty, not migration coverage. |

## At a glance

| Outcome | Standing |
| --- | --- |
| Existing quality baseline | Source-inspected; formatting and structural reporting already exist |
| Human-readable standard | D01 E1 proposed decision recorded; exact settings not ratified |
| Automatic reformat | Held until ratification, final pipeline proof and overlapping branches settle |
| Cursor module batches | Held until formatting migration lands on main |
| Human ownership | Not demonstrated |

```mermaid
flowchart LR
    A[Existing rules and tooling] --> B[D01 standard and pilot]
    B --> C[Converge branches]
    C --> D[Mechanical migration]
    D --> E[Cursor module batches]
    E --> F[Cold-reader walkthrough and acceptance]
```

## Achieved so far

The published repository already contains code-craft and scan-first narration rules, Prettier, ESLint, EditorConfig, changed-file checks and structural hotspot reporting. The owner has selected the order of work: design, automatic formatting, then module renewal. These are starting assets, not proof of the new style or coverage.

## What remains

1. Select the human-readable style and enforcement on representative actual modules.
2. Validate deterministic fixers, migration scope and exclusion/proof strategy.
3. Settle overlapping in-flight source work and integrate the mechanical migration separately.
4. Review/renew inventoried modules with bounded Composer batches; record coverage and regression evidence.
5. Walk representative execution paths with the owner and close only the demonstrated scope.

## Now and next decision

**Current focus:** [HOR-D01 E1 proposed decision](../../../designs/open/human-readability-foundation/E1.md); owner-reported prototype passed on three real files and a negative fixture at `2ac2a57d5875113c6fbc5b4ab04d1752c5675866`. **Next milestone:** ratify visual standard and bounded pipeline; then prepare isolated construction and verify pinned Stylistic integration. No implementation commission, migration or module sweep yet.

**Risks:** concurrent source drift, formatter transformations that change semantics (including whitespace-sensitive content), inaccurate comments or local refactors that alter authority/failure paths, and existing qualification evidence mistaken for proof of new source. Keep each gate explicit and work proportionate.

Update both programme files after material milestones and reestimate effort using actual receipts; keep inventory coverage separate. [Technical scope](UNDERTAKING.md) · [status](../../../../STATUS.md) · [active work](../../../QUEUE.md).
