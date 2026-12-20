# MEX-02 | The model-execution package

**State:** Done

**Standing:** Landed on `main` 2026-12-20 in the MEX-E1 squash that carries this record, with migration `0030_model_call_cutover`. [Review 01](review-01.md) conditions closed.

## Outcome

`packages/ai/model-execution` (`@offscreen/model-execution`) runs one funded model call end to end on its own `model_call` table. It also provides recovery and the agent-step adapter, under the design's scope, `admit` and early-identity rules.

## Requirements

[MEX-1..27](../../../../../packages/ai/model-execution/REQUIREMENTS.md), built to the [baselined design](../../PROPOSAL.md). The financial-integrity requirements for dispatch and settlement are unchanged.

## Scope

In scope:

- the new package, its README and its requirement set;
- the inventory rows;
- the `.dependency-cruiser.cjs` and `eslint.config.mjs` control edits the design names.

Not in scope: Story Play, the migration and the registry. Those belong to MEX-03.

## Specification impact

There is a new requirement set, MEX-1..27, and every statement is built and tested. No other unit's specification changes here. Story Play's consumption statements are written in MEX-03.

## Plan

One developer subtask built the package and the MEX-04 test, specification tests first. It then applied the lead's corrections (`4f0add3b0`) and the review 01 conditions (`ba3622c76`).

## Verification plan

- The package's integration suite runs against a disposable PostgreSQL with the scripted provider.
- A public-surface test checks the package's exports.
- The built-result review.
- `check:structure` runs at the join, with the control edits declared.

## Footprint

Lines added, from `git diff --numstat 6d83b6732..ba3622c76`. All files are new except the inventory, lint and lockfile lines.

| Kind                                              | Lines added |
| ------------------------------------------------- | ----------- |
| Source (`src/`)                                   | 1,055       |
| Tests and fixtures                                | 1,623       |
| Documentation (README, REQUIREMENTS, inventories) | 134         |
| Configuration (package.json, tsconfigs)           | 65          |
| Lint controls                                     | 24          |
| Lockfile (generated)                              | 40          |

## Progress

- `5927af341`: the package and its specification tests.
- `4f0add3b0`: the lead's corrections (the scope race lock, `admit` at settlement, Story Play's request left unchanged).
- `ba3622c76`: the review 01 conditions.
- Integration: 36 of 36 PASS, run twice by the developer. The lead has not rerun them.

## Unit specification coverage

CI's coverage floor (lines 85%, branches 75%) counts unit tests only. The package's `test/unit/` specs reach 96.17% lines and 98.46% branches across 56 cases, over a scripted database. They prove MEX-1..6, 8..10, 12..21, 25 and 27, plus MEX-7's call points. MEX-11, MEX-23, MEX-24 and MEX-26's concurrent race stay proven by the integration suite.

**Known limitation:** the unit harness replaces Usage's five attempt functions on Usage's compiled modules (`attempts.js`, `settlement.js`, `clearance.js`). A move of one of them inside Usage breaks these tests loudly, never silently.
