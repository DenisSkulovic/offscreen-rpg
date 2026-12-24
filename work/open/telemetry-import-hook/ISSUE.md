# TEL-01 | A started process wraps only the modules that telemetry instruments

**Type:** Improvement
**State:** Proposed
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** none yet
**Selected by:** not selected

## Outcome

The Worker and the API start sooner and hold less memory, and Pino and `pg` are still instrumented in both.

## Requirements

- **Kind of change:** maintenance (perfective).
- **Requirements built to:** OBS-8 and OBS-15 of [Observability](../../../packages/foundation/observability/REQUIREMENTS.md).
- **Open questions:** whether `include` may be used. The README of import-in-the-middle calls it incompatible with `internals: true`, which OpenTelemetry uses.

## Findings

`packages/foundation/observability/src/telemetry/node-sdk.client.ts:64` registers OpenTelemetry's import hook for every ES module. [FE-18](../frontend-standard/fe-18-server-es-modules/ISSUE.md) holds what that costs a Worker. Its reviewer tried import-in-the-middle's `include`, naming only the instrumented modules: a ready Worker held about 590 MB instead of 634 to 657 MB and was usually ready 1.4 to 1.9 s sooner.

## Scope

- **In scope:** the registration of the hook, and the test below.
- **Out of scope:** which libraries are instrumented; the hook of Web, which is off.

## Plan

1. A test first: in the started API and the started Worker, a Pino record is exported and a `pg` statement is measured.
2. Then `include`, if that test and OpenTelemetry's own use of the hook allow it.

## Verification plan

- **Acceptance criteria:** the test passes before and after, and fails without the hook for Pino; the start and the memory of both applications are measured before and after.
- **Checks and verification points:** the integration suites of `observability`, `apps/api` and `apps/worker`.
