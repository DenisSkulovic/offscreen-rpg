# Change: correct historical workstation memory aggregation (MON-REP-01)

**State:** Candidate, awaiting independent built-result review; not joined.
**Kind:** `implementation` (defect correction).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-09, from the OBS-REQ-01 simplification assessment; compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Primary governing heading:** [clock, schema and measurement semantics (v1)](../../../../docs/technical/platform/workstation-observability.md#clock-schema-and-measurement-semantics-v1).
> **Known trap / contrary case:** treating raw windows and minute/hour rollups as independent observations (they are resolutions of the same samples), or "fixing" it by fractionally allocating a coarse bucket, inventing its missing samples or silently dropping it.
> **Scope/permission:** `infra/monitoring/report.py`, the export manifest note, their tests and the canonical documentation; no collector, schema, storage, CLI, dependency or release-source change.

## Outcome and motivation

`infra:monitor:report` counts each host memory sample once. Before this Change, `merge_host_metric_stats` added every `host_window` and `host_rollup`; the collector feeds every raw window into both the minute and hour rollups, so one sample could count three times. `nested_runtime_attribution` also reported the last raw window's minimum as `hostMemAvailableMinBytes` instead of the minimum of the applicable observations.

## Authority and baseline

- **Technical:** the governing heading above ("merge using sums/counts", rollups "within session/boot clock segment", "no fabricated time precision").
- **Baseline:** planner-observed `53090524f`; built on `main` `49f07e317` (no monitoring or governing-doc delta between them).
- **Integration:** `main`, after independent built-result review.

## Design (as built)

- `select_host_evidence`, local to `report.py`: per `(scopeId, collectorSession)` (scope carries the boot), place each record on the monotonic window-start axis using `host.rollup_host_windows` membership (a window belongs to the bucket that holds its start). Select raw windows first, then minute, then hour rollups; admit a coarser bucket only where no selected finer evidence overlaps it. The overlap check is a bisect over each finer tier's sorted intervals, with prefix window counts: O(n log n), no pairwise comparison.
- An excluded bucket is disclosed in `coverage.incompleteBuckets` when the finer evidence inside it covers fewer than its `observedWindows`, or when a finer interval straddles its edge. Records with a missing or ambiguous interval or identity, and same-tier overlaps, are counted in `unusableRecords` or `ambiguousRecords`; none of these is counted. `coverage.complete` and the report's `partialRange` reflect all three.
- `merge_host_metric_stats` merges the selected blocks with the existing `MetricStats.merge`. Blocks with no usable observation stay unknown.
- `hostMemAvailableMinBytes` is the minimum of the selected aggregate, passed into `nested_runtime_attribution`; its second calculation is removed.
- `spikeMaxRetained` is unchanged: the highest observed raw sample, documented as an observed extreme, not a kernel peak.
- Resolution limit: records are still selected by emission `observedAt` (query contract unchanged). A rollup emitted inside the window may include samples from just before it; the `coverage.selectionNote` and the doc say so.
- Export: CSV schema and rows unchanged. The manifest's existing `resolutionNote` now says raw and rollup rows may cover the same samples and must never be summed or averaged together. It stays under the 256-character limit of the export's secret scanner.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                    | Related documents/maps to inspect                                        | Evidence/decision |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------- |
| Product   | unchanged because workstation monitoring has no product page                                                                                                                                                                                                                 | none                                                                     | n/a               |
| Technical | changed: `workstation-observability.md` (aggregate selection, minimum, spike semantics, report resolution limit, CSV non-additivity); `observability-native-infrastructure.md` (release deadline/cancellation discrepancy recorded as an unresolved gap; contract unchanged) | `infra/monitoring/README.md` defers to the doc (unchanged)               | review            |
| Code      | changed: `infra/monitoring/report.py`, `infra/monitoring/export.py` (manifest note string only); negative: no collector, `host.py`, `records.py`, `storage.py`, CLI or `infra/platform` source change                                                                        | `collector.py::_accumulate_rollups`, `host.py::rollup_host_windows` read | `git diff --stat` |
| Related   | tests: `tests/test_report.py`, `tests/test_export.py`                                                                                                                                                                                                                        | none                                                                     | focused tests     |

## Acceptance and assigned proof

- **Counterexamples (in `test_report.py` / `test_export.py`):** the same samples in raw, minute and hour tiers count once; an older minute rollup plus sparse recent raw windows keeps the weighted mean; an older hour bucket survives raw expiry; a partially overlapping bucket neither duplicates nor claims completeness; an hour bucket covered by minute rollups counts once; distinct session and boot identities are not deduplicated; empty and missing metric evidence stays unknown; a record without an interval is disclosed, not counted; 3,600 windows against 60 minute rollups select ordered; the host minimum lies in an earlier record and the retained raw spike stays correct; the export keeps raw and rollup rows and discloses non-additivity.
- **Negative control:** the new report tests run against `main`'s `report.py` (plus a selection stub needed for the import): 6 FAIL and 4 ERROR, which shows the tests detect the defect.
- **Verification:** all 11 monitoring Python suites PASS; `pnpm check:structure` PASS against `49f07e317`; remark clean on changed Markdown. Live installation, a running collector and real historical state are NOT RUN.

## Handoff and next action

Independent built-result review, then join. Not addressed here (other owners): `collector.py` feeds a raw window to a bucket only by flush count, so a window that falls outside its nominal bucket is omitted from that rollup and reported only as lower coverage (collector speculative generality was a separate assessment lead).

## Reconciliation ledger (required before Done)

| Affected selected claim/heading                                        | Authority | Target delta                                                                  | Source delta & inspected SHA                           | Status/evidence tier     | Negative proof                                        | Map/link update |
| ---------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------ | ----------------------------------------------------- | --------------- |
| workstation-observability.md#clock-schema-and-measurement-semantics-v1 | technical | changed: non-overlapping selection, aggregate minimum, observed-extreme spike | `report.py`; `49f07e317`                               | candidate; focused tests | old `report.py` fails the counterexamples             | none            |
| workstation-observability.md#historical-interfaces-and-acceptance      | technical | changed: report resolution limit; CSV rows non-additive                       | `report.py`, `export.py`; `49f07e317`                  | candidate; focused tests | CSV header unchanged                                  | none            |
| observability-native-infrastructure.md#whole-observation-deadline      | technical | changed: unresolved gap recorded; contract and source unchanged               | `identity.mjs:38-42`, `common/commands.mjs:30-34` read | source-observed          | no executable or release-environment path in the diff | none            |
