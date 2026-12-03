# WRK-D01 | Proposed Worker retirement construction

**Standing:** proposed, no independent readiness, commission or selection. Reviewed `main` `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`, 2026-12-03. [Selected E1](../../../designs/open/worker-pod/FIRST-WORKER.md).

| Change | Outcome | State |
| --- | --- | --- |
| [WRK-01](wrk-01-lifecycle-health/CHANGE.md) | Retire inherited Worker machinery, retain minimal fail-closed skeleton and independent tiny native test; exact app/manifest closure | Proposed, not a dispatch packet; counterpart integration gated |
| [WRK-02](wrk-02-observability/CHANGE.md) | Withdrawn; actual workload activation owns OBS | Superseded, do not dispatch |
| [WRK-03](wrk-03-real-composition/CHANGE.md) | No first real workload selected | Superseded, do not dispatch |

Keep WRK-01 ID and legacy folder for continuity; do not dispatch the previous lifecycle/health tasks. Proposed target `implementation/worker-pod`, only after ratification/readiness/commission. WRK owns app/test closure; TMP owns package and actual consumer closure, INFRA shared image/chart/CI, DEV slot/Tilt/status. Coordinate compatible integration before deleting required app entrypoints/roles; TMP package deletion follows actual consumer removal. No OBS prerequisite, live proof or product activation. No QUEUE edit, no branch creation here. Historical proof is not new evidence. No independent chart or shared-tooling writes.
