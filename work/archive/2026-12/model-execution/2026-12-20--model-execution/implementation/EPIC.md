# MEX-E1 | Funded model execution outside Story Play

**State:** Done

**Standing:** MEX-01 to MEX-04 are on `main`; MEX-01 landed alone (`60182a284`), MEX-02 to MEX-04 in the squash that carries this record. Native and browser suites NOT RUN.

**Progress (2026-12-20):**

- MEX-01 is on `main` (`60182a284`).
- MEX-02, MEX-03 and MEX-04 are built, reviewed and joined on `implementation/model-execution` (pushed; tip recorded in the latest commit).
- The epic branch has `origin/implementation/text-persistence` (`c1f4fc60e`) merged in.
- Checks on the epic tip:
  - `check:structure` passes with `--allow-control-change 62a4cf722`, the revision of the reviewed control edits;
  - the pre-push hook passed (126 tasks);
  - model-execution integration 36/36.
- Still owed before the epic joins `main`:
  1. TP-E1 and USG-D02-02 must be on `main`.
  2. Then regenerate migration `0027` with its final number.
  3. Then move Usage metering's route `host` and `route_mismatch` handling into the package's reservation.
  4. Then run the joint gate: the full Story Play, model-execution and db-migrations integration suites.

**Outcome:** a generic agent runs funded model calls through `@offscreen/model-execution` with no story; Story Play uses the same mechanism; `story_model_call` and `model-call/` are gone; findings A and C are fixed. Design: [PROPOSAL.md](../PROPOSAL.md) at `00bf52b76`.

**Done:** every MEX statement passes its specification test; the moved SP statements are replaced by consumption statements whose tests pass; the migration's copy and abort tests pass on disposable PostgreSQL; the standalone integration test passes; LOC before/after reported. Applying the migration to any existing database is outside this epic.

**Branches:** MEX-01 lands on `main` alone (`change/mex-01-quote-and-routing`, from this design branch so the records land with it). MEX-02..04 use integration branch `implementation/model-execution`, cut from the TP integration branch for MEX-02 and moved onto `main` once TP-E1 and USG-D02-02 have landed; it joins `main` as a whole.

## Issues

| Issue                                              | Outcome                                                                                                        | Owns                                                                                                            | Base                            |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| [MEX-01](mex-01-quote-and-routing/ISSUE.md)        | Models computes the reservation quote and builds OpenRouter provider routing; Story Play calls them            | `packages/ai/models/src/execution/{quote,routing}.ts`, Models CONTRACT, Story Play `compose.ts` (two functions) | now                             |
| [MEX-02](mex-02-model-execution-package/ISSUE.md)  | The package meets MEX-1..n on its own table                                                                    | `packages/ai/model-execution/`                                                                                  | TP integration branch           |
| [MEX-03](mex-03-story-play-cutover/ISSUE.md)       | Story Play runs every call through MEX; one migration moves `story_model_call` rows into `model_call` or stops | `packages/domain/story-play`, migration, `tools/db-migrations`, lint rules                                      | main after TP-E1 and USG-D02-02 |
| [MEX-04](mex-04-standalone-demonstration/ISSUE.md) | A generic agent runs funded calls with no story                                                                | `packages/ai/model-execution/test/integration/standalone-agent.integration.ts`                                  | with MEX-02                     |

## Dependencies and collisions

| Relationship | Issues                                | Why                                                                                                                                                 |
| ------------ | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Independent  | MEX-01                                | Pure functions; Story Play `compose.ts` keeps its call sites. Textual neighbour of USG-D02-02's `reservationRoute` in `compose.ts` (lead informed). |
| Source       | TP-E1 store → MEX-02                  | `stored_text(scope_id, id)`, `text_scope`, `./store`.                                                                                               |
| Source       | MEX-02 → MEX-03, MEX-04               | They call the package.                                                                                                                              |
| Acceptance   | MEX-02 ↔ MEX-03 ↔ MEX-04              | Knip refuses an unconsumed package: one join.                                                                                                       |
| External     | TP-E1 and USG-D02-02 on main → MEX-03 | Both edit `model-call/*`, `context.ts`, `compose.ts`, `inspection/steps.ts`; MEX-03 moves their final code.                                         |
| Shared       | migration number                      | Taken only when Usage 0025 and TP's cutover migration are on main.                                                                                  |
| Shared       | lockfile                              | MEX-02 adds one workspace; regenerate at join, never hand-merge.                                                                                    |

## Verification plan

Smallest check per issue: MEX-01 Models unit tests + Story Play typecheck; MEX-02 the package's integration suite on a disposable PostgreSQL container; MEX-03 Story Play spec suites that touch calls, the migration test, `check:structure`; the pre-push hook and CI run the rest. No provider is called; no existing database is touched.
