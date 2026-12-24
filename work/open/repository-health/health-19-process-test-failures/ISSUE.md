# HEALTH-19 | Two tests of started processes no longer fail now and then

**Type:** Fix
**State:** Proposed
**Blocked:** no
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Branch:** none yet
**Selected by:** not selected

## Outcome

The cause of each failure below is known, and corrected where it lies.

## Requirements

- **Kind of change:** maintenance (corrective).
- **Requirements built to:** WRK-22 and WRK-35 of the [Worker](../../../../apps/worker/REQUIREMENTS.md); the end-to-end run leaves nothing behind ([end-to-end testing](../../../../.agents/rules/end-to-end-testing.md)).
- **Open questions:** both causes.

## Findings

Seen on 2026-12-25 in [FE-18](../../frontend-standard/fe-18-server-es-modules/ISSUE.md).

- **SIGHUP**, `apps/web/e2e/support/services.integration.ts:99`, "a run ended by SIGHUP leaves no service and no application process". `isAlive(app)` was still true right after the run ended, at line 115. It failed in two of three runs before any server code had changed, and passed once after. The SIGINT case beside it always passed. The end of the application may be sent but not awaited; that is a guess.
- **WRK-22 WRK-35**, `apps/worker/test/integration/running-process.integration.ts:60`, failed once, before the case itself began: the started Worker did not answer `/readyz` within 20 s. The suites of other packages ran beside it. It passed in the nine runs since. The Worker's output was not kept. Its ports are drawn free and then released, so another process may have taken one; that is a guess too.

## Scope

- **In scope:** the two tests, and the end of an end-to-end run if the fault is there.
- **Out of scope:** a longer wait or a retry that hides the cause.

## Plan

1. Let a failure of either show what the process printed.
2. Repeat each under load until it fails, and read why.
3. Correct the cause.

## Verification plan

- **Acceptance criteria:** each passes 20 times in a row while another suite runs.
- **Checks and verification points:** the integration suites of `apps/web` and `apps/worker`.
