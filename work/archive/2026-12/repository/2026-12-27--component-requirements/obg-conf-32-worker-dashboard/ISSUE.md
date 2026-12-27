# OBG-CONF-32 | The Overview dashboard shows every Worker source

**Type:** Fix
**State:** Done
**Standing:** Closed 2026-12-11.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md), following [WRK-CONF-03](../wrk-conf-03-worker-unit-ends/ISSUE.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 ("proceed")

## Outcome

The panels OBG-32 of the [development Grafana group](../../../../../../infra/platform/observability/dev/REQUIREMENTS.md#required-behavior) asks for are on the Overview dashboard, and every query runs. OBG-32 stays marked not built until a running Worker's data has been shown in them.

## Requirements

- **Kind of change:** corrective maintenance against OBG-32, unchanged, with OBG-17 (every dashboard query runs without error, and no data is shown as no data).

## Changes

A row "Worker | units by role and source" on the Overview dashboard, every series split by role and source:

- per process, units in flight against the cap;
- units ended per second by outcome, dead-lettered included, and units the source could not run;
- unit duration and wait before starting, at the 95th percentile, by unit kind;
- per process, drain duration and the units a drain stopped, read as recorded: a drain is recorded once, as the process stops, so a rate or increase over it would show nothing.

## Review

The independent review found one High finding: the drain queries used `increase()`, which needs two samples, while a drain is recorded once as the process stops, so real drains would have shown no data. They now read the recorded values per process. It also found in-flight units summed across processes against a single cap (Medium), now both per process, and that the static test cannot show the panels display data (Medium): hence OBG-32 stays not built.

## Verification

- `node --test --test-concurrency=1 infra/platform/observability/tests/dev-group.integration.mjs` against a disposable local group (pinned images, nothing pulled): 17 pass, 0 fail, 2 todo (OBG-30 and OBG-31, which are not this change's). This includes OBG-17, every dashboard query run through Grafana, and the new OBG-32 test.
- The panels with a running Worker's data: NOT RUN.
