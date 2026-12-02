# Human Ownership Renewal | the big picture

**Checked:** 2026-12-02 · **Outcome target:** `main` · **Evidence baseline:** [`eb79e7a30439c932dbbffd7b1926fa7bbafab39f`](https://github.com/DenisSkulovic/offscreen-rpg/commit/eb79e7a30439c932dbbffd7b1926fa7bbafab39f) · **Evidence limit:** published source and policy inspection only; no local worktree, full inventory or runtime verification. [Programme and Design map](UNDERTAKING.md).

## Why

The owner wants to read, understand and maintain the platform personally. Dense AI-authored code slows down even the first reading. Make the source visually consistent first, then use Cursor Composer for meaningful narration and bounded local readability improvements across the maintained tree.

## Rough progress

Initial judgment of engineering effort and integration risk, not measured code coverage or a schedule. Uncertainty approximately ±20 percentage points before the inventory and pilot. Existing machinery earns limited credit; none of the new migration or module sweep is demonstrated.

| Track | Complete | Remaining | Why / progress |
| --- | ---: | ---: | --- |
| Standards and automated tooling | ~25% | ~75% | `■■■■■□□□□□□□□□□□□□□□` Prettier, ESLint, EditorConfig, changed-file quality checks and narration rules exist; selected new style/pipeline unresolved |
| Mechanical migration | 0% | 100% | `□□□□□□□□□□□□□□□□□□□□` No pilot, eligible inventory or branch convergence verified |
| Module renewal and human navigation | 0% | 100% | `□□□□□□□□□□□□□□□□□□□□` Existing craft policy is useful but no new sweep or module acceptance |
| **Overall** | **~10%** | **~90%** | `■■□□□□□□□□□□□□□□□□□□` Initial estimate, rough weights 30/20/50; weighted 7.5%, rounded to 10% |

## At a glance

| Outcome | Standing |
| --- | --- |
| Existing quality baseline | Source-inspected; formatting and structural reporting already exist |
| Human-readable standard | D01 selected for investigation; exact settings not ratified |
| Automatic reformat | Held until D01 decisions, pilot and overlapping branches settle |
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

**Current focus:** [HOR-D01](../../../designs/open/human-readability-foundation/README.md) investigation only. **Next milestone:** representative before/after source and a concrete, compatible automatic formatting pipeline. **Supervisor decision:** ratify the selected D01 standard and migration boundaries after inspection; no implementation commission yet.

**Risks:** concurrent source drift, formatter transformations that change semantics (including whitespace-sensitive content), inaccurate comments or local refactors that alter authority/failure paths, and existing qualification evidence mistaken for proof of new source. Keep each gate explicit and work proportionate.

Update both programme files after material milestones and reestimate effort using actual receipts; keep inventory coverage separate. [Technical scope](UNDERTAKING.md) · [status](../../../../STATUS.md) · [active work](../../../QUEUE.md).
