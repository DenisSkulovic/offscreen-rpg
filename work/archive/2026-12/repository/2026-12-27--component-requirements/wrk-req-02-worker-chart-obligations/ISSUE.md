# WRK-REQ-02 | The release chart owes the Worker its grace period and probes

**Type:** Documentation
**State:** Done
**Standing:** Closed 2026-12-11.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md), following [WRK-REQ-01](../wrk-req-01-worker-requirements/ISSUE.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (accepted with WRK-REQ-01; waited for INFRA-REQ-01 to reach `main`)

## Outcome

The [application workloads set](../../../../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md) states what the Worker needs from the release chart: WL-17, a termination grace period longer than its drain, cancellation and cleanup, and WL-4, probes on its three health paths with health listening on the Pod's address. Both are marked not built, with `todo` specification tests.

## Requirements

- **Kind of change:** requirements change, written into the owning set, as cross-unit needs are ([WRK-58, WRK-21, WRK-27 to WRK-29](../../../../../../apps/worker/REQUIREMENTS.md)).
- WL-14 and WL-15, the IDs drafted in WRK-REQ-01, had since been given to other statements, so these take the next free IDs.

## Verification

- `node --test infra/kubernetes/charts/storyhand/tests/chart.test.mjs`: 0 pass, 0 fail, 16 todo.
- Links resolve (`remark --frail`).
