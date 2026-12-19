# HEALTH-11 | The temporal setup launcher test no longer fails on a repeated port

**Type:** Defect (test)
**State:** Done
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19

## Outcome

`service temporal setup forwards two ports...` in `infra/development/launcher.test.mjs` is deterministic. In CI it failed once with `temporal ports must differ from other optional ports`.

## Requirements

- **Kind of change:** maintenance against the baseline.
- **Requirements built to:** [infra/development REQUIREMENTS](../../../../infra/development/REQUIREMENTS.md): optional service ports are distinct. The product guard is correct and unchanged; a user chooses ports explicitly.
- **Open questions:** none.

## Scope

- **In scope:** the test's `freePort()` helper.
- **Out of scope:** product code.
- **Investigated source:** `infra/development/config.mjs` `setupTemporal`, `otherOptionalPorts`.
- **Removed or replaced:** none.

## Specification impact

| Specification | Disposition | Evidence or decision               |
| ------------- | ----------- | ---------------------------------- |
| Product       | unchanged   | no behavior change                 |
| System        | unchanged   | no behavior change                 |
| Component     | unchanged   | the distinctness guard is required |
| Related pages | unchanged   |                                    |

## Plan

1. `freePort()` binds port 0 and closes it, so the kernel can hand the same port out again. A later draw then equalled the Redis port file an earlier test left in the shared tree. Remember issued ports and redraw on a repeat.

## Verification plan

- **Acceptance criteria:** no draw repeats within a run; the launcher test file passes.
- **Checks and verification points:** `node --test infra/development/launcher.test.mjs`.
- **Not assigned here:** other checks.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                | 0            | 0              |
| Tests         | 10             | 1                | 9            | 1              |
| Documentation | 50             | 0                | 50           | 0              |

## Progress

Done. The old draw repeated a port 13350 times in 20000 sequential draws on this host, so a collision with an earlier test's port is likely, not rare. The `ENOENT infra/images/Dockerfile.worker` line is not a second defect: it is the `todo` test IMG-7 (not built) in `infra/images/tests/native-artifacts.test.mjs`, which reports its expected error in the same CI log.

## Verification record

`launcher.test.mjs`: 65 pass, 0 fail.
