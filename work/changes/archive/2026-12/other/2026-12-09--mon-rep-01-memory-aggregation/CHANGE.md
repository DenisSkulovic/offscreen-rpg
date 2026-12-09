# Change: correct historical workstation memory aggregation (MON-REP-01)

**State:** Done (2026-12-09). Independent built-result review of `d8fdcd730` (observed main `c359f5b92`): **REVISE**; aggregation algorithm, weighted statistics, identity separation, minimum correction, export compatibility and structure accepted for continuation; H01 (coverage semantics) and H02 (interval contract) corrected at `88652f993`. Independent focused confirmation **ACCEPTED** at `88652f9937900d5e465d7ac755be931f32a57d0e` (observed main `c359f5b92`): H01 and H02 closed, earlier accepted findings and proof boundaries intact, no Critical or High. Squash-joined to `main` at `a4129870d` ([archive ledger](../../README.md)). No live monitoring qualification is claimed.
**Kind:** `implementation` (defect correction).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-09, from the OBS-REQ-01 simplification assessment; compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Primary governing heading:** [clock, schema and measurement semantics (v1)](../../../../../../docs/technical/platform/workstation-observability.md#clock-schema-and-measurement-semantics-v1).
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
- An excluded bucket counts as replaced only when the finer evidence inside it covers the whole nominal bucket (`width / 1 s` windows) with no straddling interval; matching `observedWindows` counts are not proof (H01). Otherwise it is disclosed in `coverage.incompleteBuckets`. Raw windows less than 1 s apart in one session are ambiguous.
- Interval contract (H02): monotonic starts must be non-negative ASCII decimals; a rollup's width must equal the `records.py` minute or hour constant for its label, its start must be aligned to that width (as the collector sets it), and `observedWindows` must be an integer from 0 to the bucket's capacity. Anything else is in `unusableRecords`, as are records with a missing identity; same-tier overlaps are in `ambiguousRecords`. None of these is counted.
- `coverage.complete` describes the evidence selection, not continuous sampling across the requested interval. It is false when nothing usable was selected, when any selected record lacks samples of the metric (`recordsWithoutMetric`), or when anything was disclosed; the report's `partialRange` follows it.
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

- **Counterexamples (in `test_report.py` / `test_export.py`):** the same samples in raw, minute and hour tiers count once; an older minute rollup plus sparse recent raw windows keeps the weighted mean; an older hour bucket survives raw expiry; a partially overlapping bucket neither duplicates nor claims completeness; a partial minute rollup of 30 windows against 30 different retained raw windows in the same bucket and identity is not counted twice and stays incomplete; a fully covered hour bucket (60 minute rollups) counts once and is complete, while a partially covered one is incomplete; no host memory evidence, including a health-only stored report, is not complete; missing and zero-sample MemAvailable is not complete; negative width, wrong width for the tier, misaligned or negative start, non-ASCII digits and impossible observed-window counts are unusable; distinct session and boot identities are not deduplicated; empty and missing metric evidence stays unknown; a record without an interval is disclosed, not counted; 3,600 windows against 60 minute rollups select ordered; the host minimum lies in an earlier record and the retained raw spike stays correct; the export keeps raw and rollup rows and discloses non-additivity.
- **Negative control:** the new report tests run against `main`'s `report.py` (plus a selection stub needed for the import): 6 FAIL and 4 ERROR, which shows the tests detect the defect.
- **Verification (correction):** `test_report` 35 and `test_export` 16 PASS; `pnpm check:structure` PASS at `32ea544cc` (base `49f07e317`).
- **Verification (first candidate):** all 11 monitoring Python suites PASS; `pnpm check:structure` PASS against `49f07e317`; remark clean on changed Markdown. Live installation, a running collector and real historical state are NOT RUN.

## Handoff and next action

Done; no further MON-REP-01 construction or review. **Inherited gap, outside this correction** (now a known gap in [workstation observability](../../../../../../docs/technical/platform/workstation-observability.md#known-gaps) for the next simplification cycle): `collector.py` feeds a raw window to a bucket only by flush count, so a window that falls outside its nominal bucket is omitted from that rollup and reported only as lower coverage (collector speculative generality was a separate assessment lead).

## Reconciliation ledger (required before Done)

| Affected selected claim/heading                                        | Authority | Target delta                                                                  | Source delta & inspected SHA                           | Status/evidence tier    | Negative proof                                        | Map/link update |
| ---------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------- | ----------------------------------------------------- | --------------- |
| workstation-observability.md#clock-schema-and-measurement-semantics-v1 | technical | changed: non-overlapping selection, aggregate minimum, observed-extreme spike | `report.py`; `49f07e317`                               | accepted; focused tests | old `report.py` fails the counterexamples             | none            |
| workstation-observability.md#historical-interfaces-and-acceptance      | technical | changed: report resolution limit; CSV rows non-additive                       | `report.py`, `export.py`; `49f07e317`                  | accepted; focused tests | CSV header unchanged                                  | none            |
| observability-native-infrastructure.md#whole-observation-deadline      | technical | changed: unresolved gap recorded; contract and source unchanged               | `identity.mjs:38-42`, `common/commands.mjs:30-34` read | source-observed         | no executable or release-environment path in the diff | none            |
