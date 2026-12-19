# MONO-17 | A unit's coverage is one command

**Type:** Improvement (tooling)
**State:** Done
**Standing:** owner acceptance pending.
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** MONO-16 plan step 1

## Outcome

Unexercised code is a lead to classify ([verification](../../../../.agents/rules/verification.md#tests-are-specification)); this gives the report that finds it, with no threshold and no gate (the floors of [HEALTH-08](../../repository-health/health-08-coverage-floors/ISSUE.md) later added a threshold per unit).

## Requirements

- A Node-test unit reports per-file line and branch coverage of its `src/**`, mapped through source maps to the TypeScript, including files no test loads (`c8`, `.c8rc.json`: `all`, `exclude-after-remap`).
- A Vitest unit reports the same through the Vitest v8 provider (`@vitest/coverage-v8`, version equal to `vitest`).
- `pnpm coverage` runs every unit one at a time and keep going past a failing unit.

## Verification record

`cache`: 100% statements, 97.36% branches. `story-play` (unit tests): 78.46% statements, 86.16% branches, 24,997 statements including unloaded files. `web/story-play`: 90.18% statements. `pnpm coverage:web` ran over all ten web units; `admin` and `apps/web` failed here for lack of a built `@offscreen/admin` and a running server, not for the script. `pnpm coverage` over all Node units: NOT RUN (long).
