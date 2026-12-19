# HEALTH-07 | Real time is a cost: atomic checks while building, only reached jobs in CI

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 ("time must be taken into consideration when deciding whether to run something or not")

## Outcome

Agents weigh the owner's real time in every decision to run a check. While building they run the one test file or unit the edit touches; before handoff the pre-push hook runs the affected units; at the merge CI runs only the jobs and tasks the change can reach.

## Requirements

- **Kind of change:** requirements change to the engineering process and the engineering environment.
- **Built to:** [AGENTS.md engineering conduct](../../../../AGENTS.md#engineering-conduct) (the owner's time), [verification: check cadence](../../../../.agents/rules/verification.md), [engineering environment: affected selection](../../../../docs/system/engineering-environment.md).

## Scope

- The rule: a new engineering-conduct bullet; the check cadence gains the atomic, affected and CI levels; the testing guide no longer asks for whole-repository runs at each handoff.
- CI: a `changes` job selects jobs from Turbo's affected graph (the pre-push hook's), and `code` runs only affected tasks. No usable base, a workflow change or a failed selection runs every job.

## Progress

Done. Landed on `main` as `9f0267a1b`. Reach probes, each change against the commit before it:

| Change                                                 | Jobs reached (of infrastructure, database, identity, design system, dependency rules) |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Documentation only                                     | none                                                                                  |
| Root configuration (`eslint.config.mjs`) or `content/` | all                                                                                   |
| Web app source                                         | infrastructure, dependency rules                                                      |
| Database package source                                | infrastructure, database, identity, dependency rules                                  |
| Design system source                                   | infrastructure, design system, dependency rules                                       |
| Image Dockerfile                                       | infrastructure                                                                        |

The `code` job always selects by input hash, not by the affected graph, because the graph does not see files outside units (review 01, High). Pushes to `main` run every job.

**Footprint:** `.github/workflows/code.yml` (the `changes` job and job conditions), `.githooks/pre-push` (affected only for changes inside units), `AGENTS.md` (one conduct bullet), `.agents/rules/verification.md` (check levels), `docs/guides/testing.md` (handoff by push), `docs/system/engineering-environment.md` (affected selection), this record. Riskiest piece: the job selection, which can let a change skip a job; a failed selection, a workflow change, a file outside units and every push to `main` run everything.

**Measured:** the land run (a workflow change, so every job) took 210 s, `code` 37 s from `main`'s cache. The documentation-only closure run took 55 s, with all five gated jobs skipped (about 8 minutes before HEALTH-06).

**Reviews:** 01 REVISE (Turbo's affected graph ignores files outside units; the requirement text claimed otherwise; `main` re-checked only its delta; renames), all fixed; confirmation REVISE (the infrastructure tests read app files), fixed; last confirmation ACCEPT at `19d329f05`.
