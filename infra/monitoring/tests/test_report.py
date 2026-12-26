#!/usr/bin/env python3
"""Unit tests for INF47 historical status/report readers."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from host import FAST_WINDOW_NS, observe_fast_window, observe_slow_counters  # noqa: E402
from host_fixtures import rollup_hour, rollup_minute, uniform_slots  # noqa: E402
from records import (  # noqa: E402
    InjectableClock,
    MetricStats,
    SCHEMA_VERSION,
    build_scope_id,
    encode_record,
    new_collector_session,
)
from report import (  # noqa: E402
    MAX_QUERY_SPAN_S,
    NetdataClient,
    QueryWindow,
    ReportError,
    aggregate_fast_spike_max,
    build_report_payload,
    build_status_payload,
    collect_clock_jumps,
    collect_operation_spans,
    companion_service_state,
    counter_deltas_same_identity,
    detect_pid_reuse_events,
    detect_stale_summaries,
    merge_host_metric_stats,
    nested_runtime_attribution,
    resolve_query_window,
    select_host_evidence,
    top_process_peaks,
)
from storage import (  # noqa: E402
    PRIVATE_DIR_MODE,
    PRIVATE_FILE_MODE,
    RecordStore,
    hour_utc_from_wall,
)

INSTALLATION_ID = "install-offscreen-test"
BOOT_ID = "boot-report"


def _private_dir() -> Path:
    path = Path(tempfile.mkdtemp(prefix="offscreen-monitor-report-"))
    path.chmod(PRIVATE_DIR_MODE)
    return path


def _clock_at(wall_s: float) -> InjectableClock:
    return InjectableClock(
        wall_seconds=lambda: wall_s,
        monotonic_ns=lambda: int(wall_s * 1_000_000_000),
    )


def _host_window(wall_s: float, mem_kib: int, *, sequence: int = 1) -> dict:
    clock = _clock_at(wall_s)
    scope = build_scope_id(INSTALLATION_ID, BOOT_ID, "host")
    start = int(wall_s) * 1_000_000_000
    return observe_fast_window(
        window_start_mono_ns=start,
        clock=clock,
        scope_id=scope,
        collector_session=new_collector_session(),
        sequence=sequence,
        observations=uniform_slots(start, mem_kib),
    )


def _raise_netdata_refused() -> dict:
    raise OSError("refused")


def _append_record(store: RecordStore, prefix: str, record: dict) -> None:
    writer = store.open_stream(prefix)
    try:
        writer.append(record)
    finally:
        writer.flush_and_close()


class ReportAggregationTest(unittest.TestCase):
    def test_spike_max_retained_across_windows(self) -> None:
        low = _host_window(1_764_000_000.0, 4_000_000)
        pulse = _host_window(1_764_000_001.0, 500_000)
        peak = aggregate_fast_spike_max([low, pulse])
        self.assertEqual(peak, 4_000_000 * 1024)
        self.assertEqual(pulse["metrics"]["MemAvailable"]["min"], 500_000 * 1024)

    def test_weighted_count_merge_not_mean_of_means(self) -> None:
        """REC-12."""
        sparse = observe_fast_window(
            window_start_mono_ns=0,
            clock=_clock_at(10.0),
            scope_id=build_scope_id(INSTALLATION_ID, "boot", "host"),
            collector_session=new_collector_session(),
            sequence=1,
            observations=uniform_slots(0, 1000, slots=(0, 1)),
        )
        dense = _host_window(20.0, 2000, sequence=2)
        merged = merge_host_metric_stats([sparse, dense], "MemAvailable")
        expected_count = sparse["metrics"]["MemAvailable"]["count"] + dense["metrics"]["MemAvailable"]["count"]
        self.assertEqual(merged["count"], expected_count)
        wrong = (sparse["metrics"]["MemAvailable"]["mean"] + dense["metrics"]["MemAvailable"]["mean"]) / 2
        self.assertNotAlmostEqual(merged["mean"], wrong)

    def test_absent_metric_stays_null_not_zero(self) -> None:
        """REC-16."""
        clock = _clock_at(30.0)
        scope = build_scope_id(INSTALLATION_ID, BOOT_ID, "host")
        minute = rollup_minute(
            [_host_window(30.0, 1000)],
            bucket_start_mono_ns=0,
            clock=clock,
            scope_id=scope,
            collector_session=new_collector_session(),
            sequence=3,
        )
        merged = merge_host_metric_stats([minute], "MemFree")
        self.assertIsNone(merged["min"])
        self.assertEqual(merged["count"], 0)

    def test_counter_reset_emits_reset_not_negative_delta(self) -> None:
        """REC-15."""
        scope = "install:boot:host"
        records = [
            {
                "scopeId": scope,
                "counters": {"vmstat.oom_kill": 3},
                "observedAt": "2026-11-24T20:00:00.000Z",
            },
            {
                "scopeId": scope,
                "counters": {"vmstat.oom_kill": 1},
                "observedAt": "2026-11-24T20:00:01.000Z",
            },
        ]
        deltas = counter_deltas_same_identity(records)
        self.assertTrue(any(item.get("kind") == "reset" for item in deltas))
        self.assertFalse(any(item.get("delta", 0) < 0 for item in deltas if item.get("kind") != "reset"))

    def test_pid_reuse_detected(self) -> None:
        scope = build_scope_id(INSTALLATION_ID, "boot", "host")
        records = [
            {
                "kind": "process_snapshot",
                "process": {
                    "pid": 99,
                    "processKey": {"scopeId": scope, "pid": 99, "starttimeTicks": 100},
                    "metrics": {"rssBytes": 1000},
                },
            },
            {
                "kind": "process_snapshot",
                "process": {
                    "pid": 99,
                    "processKey": {"scopeId": scope, "pid": 99, "starttimeTicks": 500},
                    "metrics": {"rssBytes": 2000},
                },
            },
        ]
        events = detect_pid_reuse_events(records)
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["newStarttimeTicks"], 500)

    def test_stale_summary_detected(self) -> None:
        records = [
            {
                "source": "runtime.kube.summary",
                "observedAt": "2026-11-24T20:01:00.000Z",
                "sourceObservedAt": "2026-11-24T19:00:00.000Z",
            }
        ]
        stale = detect_stale_summaries(records, stale_s=30.0)
        self.assertEqual(len(stale), 1)

    def test_nested_double_count_flag(self) -> None:
        """REC-11."""
        value = 42_000
        records = [
            {"kind": "docker_snapshot", "container": {"memoryBytes": value}},
        ]
        nested = nested_runtime_attribution(records, host_mem_available_min=value)
        self.assertTrue(nested["doubleCountRisk"])

    def test_incomplete_operation_span(self) -> None:
        """REC-26."""
        records = [
            {
                "kind": "operation",
                "operation": {"event": "phase-end", "phaseId": "p1", "resultCode": "success"},
            }
        ]
        spans = collect_operation_spans(records)
        self.assertEqual(len(spans["incomplete"]), 1)
        self.assertEqual(spans["correlationNote"], "temporal overlap only; no automatic causality")

    def test_clock_jump_collected(self) -> None:
        """REC-9."""
        records = [{"kind": "host_window", "clockJump": {"detected": True, "deltaSeconds": 20.0}}]
        jumps = collect_clock_jumps(records)
        self.assertEqual(len(jumps), 1)

    def test_process_rss_and_pss_separate(self) -> None:
        """REC-11."""
        records = [
            {
                "kind": "process_snapshot",
                "process": {
                    "pid": 1,
                    "processKey": {"scopeId": "s", "pid": 1, "starttimeTicks": 1},
                    "metrics": {"rssBytes": 100, "cpuTicks": {"total": 5}},
                },
            },
            {
                "kind": "process_snapshot",
                "source": "process-pss-top",
                "pssTop": [{"pid": 1, "pssBytes": 80}],
            },
        ]
        peaks = top_process_peaks(records, limit=5)
        self.assertEqual(peaks["rssTop"][0]["peakRssBytes"], 100)
        self.assertEqual(peaks["pssTop"][0]["pssBytes"], 80)


SESSION_A = "session-a"
SCOPE_A = build_scope_id(INSTALLATION_ID, "boot-a", "host")
KIB = 1024


def _session_windows(
    first_s: int,
    count: int,
    mem_kib: int,
    *,
    session: str = SESSION_A,
    scope: str = SCOPE_A,
    ticks: int = 5,
) -> list[dict]:
    """Consecutive 1 s windows on one session's monotonic axis (start = first_s + i seconds)."""
    windows = []
    for index in range(count):
        start = (first_s + index) * FAST_WINDOW_NS
        windows.append(
            observe_fast_window(
                window_start_mono_ns=start,
                clock=_clock_at(float(first_s + index)),
                scope_id=scope,
                collector_session=session,
                sequence=index + 1,
                observations=uniform_slots(start, mem_kib, slots=range(ticks)),
            )
        )
    return windows


def _rollup(rollup, windows: list[dict], bucket_start_s: int, *, session: str = SESSION_A, scope: str = SCOPE_A) -> dict:
    return rollup(
        windows,
        bucket_start_mono_ns=bucket_start_s * FAST_WINDOW_NS,
        clock=_clock_at(float(bucket_start_s)),
        scope_id=scope,
        collector_session=session,
        sequence=1,
    )


class HostEvidenceSelectionTest(unittest.TestCase):
    def test_same_samples_in_raw_minute_and_hour_count_once(self) -> None:
        """REC-13."""
        raw = _session_windows(0, 60, 1000)
        minute = _rollup(rollup_minute, raw, 0)
        hour = _rollup(rollup_hour, raw, 0)
        merged = merge_host_metric_stats([hour, minute, *raw], "MemAvailable")
        self.assertEqual(merged["count"], 300)
        self.assertEqual(merged["sum"], 300 * 1000 * KIB)
        coverage = merged["coverage"]
        self.assertEqual(coverage["selectedRecords"], {"raw": 60, "minute": 0, "hour": 0})
        self.assertEqual(coverage["excludedOverlapping"], 2)
        # The minute bucket is fully covered; the hour bucket's other 3540 nominal windows are unproven.
        self.assertFalse(coverage["complete"])
        detail = coverage["incompleteBuckets"]
        self.assertEqual([(item["label"], item["windowsFromFinerEvidence"], item["nominalWindows"]) for item in detail], [("hour", 60, 3600)])

    def test_older_minute_rollup_and_recent_sparse_raw_keep_weighted_mean(self) -> None:
        """REC-13."""
        older = _rollup(rollup_minute, _session_windows(0, 60, 1000), 0)
        recent = _session_windows(60, 10, 4000, ticks=2)
        merged = merge_host_metric_stats([older, *recent], "MemAvailable")
        self.assertEqual(merged["count"], 300 + 20)
        self.assertAlmostEqual(merged["mean"], (300 * 1000 + 20 * 4000) * KIB / 320)
        self.assertNotAlmostEqual(merged["mean"], (1000 + 4000) * KIB / 2)
        self.assertTrue(merged["coverage"]["complete"])

    def test_older_hour_bucket_survives_raw_expiry(self) -> None:
        """REC-13."""
        older = _rollup(rollup_hour, _session_windows(0, 120, 1000), 0)
        recent = _session_windows(3600, 5, 3000)
        merged = merge_host_metric_stats([older, *recent], "MemAvailable")
        self.assertEqual(merged["count"], 120 * 5 + 5 * 5)
        self.assertEqual(merged["coverage"]["selectedRecords"], {"raw": 5, "minute": 0, "hour": 1})
        self.assertEqual(merged["min"], 1000 * KIB)

    def test_partially_overlapping_bucket_neither_duplicates_nor_claims_complete(self) -> None:
        """REC-13."""
        bucket = _session_windows(0, 60, 1000)
        minute = _rollup(rollup_minute, bucket, 0)
        retained = bucket[30:]
        merged = merge_host_metric_stats([minute, *retained], "MemAvailable")
        self.assertEqual(merged["count"], 30 * 5)
        coverage = merged["coverage"]
        self.assertFalse(coverage["complete"])
        self.assertEqual(coverage["incompleteBucketCount"], 1)
        detail = coverage["incompleteBuckets"][0]
        self.assertEqual((detail["label"], detail["observedWindows"], detail["windowsFromFinerEvidence"]), ("minute", 60, 30))

    def test_fully_covered_hour_bucket_counts_once_and_is_complete(self) -> None:
        """REC-13."""
        windows = _session_windows(0, 3600, 1000)
        minutes = [_rollup(rollup_minute, windows[i : i + 60], i) for i in range(0, 3600, 60)]
        hour = _rollup(rollup_hour, windows, 0)
        merged = merge_host_metric_stats([hour, *minutes], "MemAvailable")
        self.assertEqual(merged["count"], 3600 * 5)
        self.assertEqual(merged["coverage"]["selectedRecords"], {"raw": 0, "minute": 60, "hour": 0})
        self.assertTrue(merged["coverage"]["complete"])

    def test_matching_counts_of_different_windows_are_not_a_replacement(self) -> None:
        """REC-13."""
        bucket = _session_windows(0, 60, 1000)
        minute = _rollup(rollup_minute, bucket[:30], 0)
        merged = merge_host_metric_stats([minute, *bucket[30:]], "MemAvailable")
        self.assertEqual(merged["count"], 30 * 5)
        self.assertFalse(merged["coverage"]["complete"])
        detail = merged["coverage"]["incompleteBuckets"][0]
        self.assertEqual((detail["observedWindows"], detail["windowsFromFinerEvidence"], detail["nominalWindows"]), (30, 30, 60))

    def test_no_host_memory_evidence_is_not_complete(self) -> None:
        self.assertFalse(merge_host_metric_stats([], "MemAvailable")["coverage"]["complete"])
        health = {"kind": "health", "scopeId": SCOPE_A, "collectorSession": SESSION_A}
        self.assertFalse(merge_host_metric_stats([health], "MemAvailable")["coverage"]["complete"])

    def test_missing_or_zero_sample_metric_is_not_complete(self) -> None:
        zero, missing = _session_windows(0, 2, 1000)
        zero["metrics"]["MemAvailable"] = {"min": None, "max": None, "sum": 0, "count": 0}
        del missing["metrics"]["MemAvailable"]
        for record in (zero, missing):
            merged = merge_host_metric_stats([record], "MemAvailable")
            self.assertIsNone(merged["mean"])
            self.assertEqual(merged["coverage"]["recordsWithoutMetric"], 1)
            self.assertFalse(merged["coverage"]["complete"])

    def test_malformed_rollup_intervals_are_unusable(self) -> None:
        """REC-13."""
        def broken(**changes: object) -> dict:
            minute = _rollup(rollup_minute, _session_windows(0, 60, 1000), 0)
            minute["rollup"].update(changes)
            return minute

        cases = {
            "negative width": broken(widthNs="-60000000000"),
            "hour width on minute tier": broken(widthNs=str(3600 * FAST_WINDOW_NS)),
            "misaligned start": broken(startMonotonicNs=str(FAST_WINDOW_NS)),
            "negative start": broken(startMonotonicNs=-60 * FAST_WINDOW_NS),
            "non-ascii digits": broken(startMonotonicNs="\u0660"),
            "more windows than the bucket holds": broken(observedWindows=61),
            "negative windows": broken(observedWindows=-1),
        }
        for name, record in cases.items():
            with self.subTest(name):
                merged = merge_host_metric_stats([record], "MemAvailable")
                self.assertEqual(merged["count"], 0)
                self.assertEqual(merged["coverage"]["unusableRecords"], 1)
                self.assertFalse(merged["coverage"]["complete"])

    def test_negative_raw_window_start_is_unusable(self) -> None:
        window = _session_windows(0, 1, 1000)[0]
        window["window"]["startMonotonicNs"] = "-1"
        self.assertEqual(merge_host_metric_stats([window], "MemAvailable")["coverage"]["unusableRecords"], 1)

    def test_slow_counter_records_are_not_memory_evidence(self) -> None:
        raw = _session_windows(0, 5, 1000)
        counters = observe_slow_counters(
            clock=_clock_at(2.0),
            scope_id=SCOPE_A,
            collector_session=SESSION_A,
            sequence=99,
            vmstat_text="oom_kill 2\n",
            stat_text="cpu  10 0 5 2 0 0 0 0 0 0\n",
        )
        self.assertEqual(counters["kind"], "host_window")
        merged = merge_host_metric_stats([*raw, counters], "MemAvailable")
        self.assertEqual(merged["count"], 25)
        self.assertEqual(merged["coverage"]["unusableRecords"], 0)
        self.assertTrue(merged["coverage"]["complete"])
        malformed = {**raw[0], "collectorSession": "session-malformed", "window": {**raw[0]["window"], "startMonotonicNs": "x"}}
        merged = merge_host_metric_stats([*raw, counters, malformed], "MemAvailable")
        self.assertEqual(merged["coverage"]["unusableRecords"], 1)
        self.assertFalse(merged["coverage"]["complete"])

    def test_distinct_session_and_boot_identities_are_not_deduplicated(self) -> None:
        """REC-9."""
        raw_a = _session_windows(0, 60, 1000)
        raw_b = _session_windows(0, 60, 1000, session="session-b")
        other_boot = _rollup(
            rollup_minute,
            _session_windows(0, 60, 1000, scope=build_scope_id(INSTALLATION_ID, "boot-b", "host")),
            0,
            scope=build_scope_id(INSTALLATION_ID, "boot-b", "host"),
        )
        merged = merge_host_metric_stats([*raw_a, *raw_b, other_boot], "MemAvailable")
        self.assertEqual(merged["count"], 3 * 300)
        self.assertEqual(merged["coverage"]["excludedOverlapping"], 0)

    def test_empty_and_missing_metric_evidence_stays_unknown(self) -> None:
        """REC-16."""
        empty = merge_host_metric_stats([], "MemAvailable")
        self.assertEqual((empty["min"], empty["max"], empty["mean"], empty["count"]), (None, None, None, 0))
        window = _session_windows(0, 1, 1000)[0]
        window["metrics"]["MemAvailable"] = {"min": None, "max": None, "sum": 0, "count": 0}
        unknown = merge_host_metric_stats([window], "MemAvailable")
        self.assertIsNone(unknown["mean"])
        self.assertIsNone(unknown["min"])

    def test_record_without_interval_is_disclosed_not_counted(self) -> None:
        """REC-13."""
        window = _session_windows(0, 1, 1000)[0]
        del window["window"]["startMonotonicNs"]
        merged = merge_host_metric_stats([window], "MemAvailable")
        self.assertEqual(merged["count"], 0)
        self.assertEqual(merged["coverage"]["unusableRecords"], 1)
        self.assertFalse(merged["coverage"]["complete"])

    def test_selection_is_ordered_not_pairwise(self) -> None:
        raw = _session_windows(0, 3600, 1000)
        minutes = [_rollup(rollup_minute, raw[i : i + 60], i) for i in range(0, 3600, 60)]
        selected, coverage = select_host_evidence([*minutes, *raw])
        self.assertEqual(len(selected), 3600)
        self.assertEqual(coverage["excludedOverlapping"], 60)
        self.assertTrue(coverage["complete"])


class ReportIntegrationTest(unittest.TestCase):
    def setUp(self) -> None:
        self.root = _private_dir()
        self.wall = 1_764_000_000.0
        self.clock = _clock_at(self.wall)
        self.scope = build_scope_id(INSTALLATION_ID, BOOT_ID, "host")
        self.store = RecordStore(self.root, self.scope, self.clock, create_root=True)

    def tearDown(self) -> None:
        self.store.shutdown()

    def _write_host_segment(self, wall: float, mem_kib: int) -> None:
        window = _host_window(wall, mem_kib)
        encode_record(window)
        hour = hour_utc_from_wall(wall)
        segment = self.root / f"fast-raw-{hour}.jsonl"
        payload = encode_record(window)
        if segment.exists():
            with open(segment, "ab") as handle:
                handle.write(payload)
        else:
            segment.write_bytes(payload)
            segment.chmod(PRIVATE_FILE_MODE)

    def test_empty_range_partial(self) -> None:
        window = QueryWindow(self.wall - 60, self.wall - 30)
        payload = build_report_payload(
            window=window,
            state_root=self.root,
            clock=self.clock,
            netdata=NetdataClient(fetch_json=lambda _url: {"charts": {}}),
        )
        self.assertTrue(payload["partialRange"])
        self.assertEqual(payload["recordCount"], 0)

    def test_status_not_installed(self) -> None:
        """REC-27."""
        missing = self.root / "does-not-exist"
        def _netdata_down(_url: str) -> dict:
            raise OSError("down")

        payload = build_status_payload(
            state_root=missing,
            clock=self.clock,
            netdata=NetdataClient(fetch_json=_netdata_down),
        )
        self.assertEqual(payload["companion"]["state"], "not_installed")

    def test_companion_stopped_without_heartbeat(self) -> None:
        """REC-27."""
        state = companion_service_state(self.root, clock=self.clock)
        self.assertEqual(state["state"], "stopped")

    def test_companion_running_with_recent_heartbeat(self) -> None:
        """REC-27."""
        heartbeat = {
            "schemaVersion": SCHEMA_VERSION,
            "kind": "coverage",
            "collectorSession": new_collector_session(),
            "source": "collector.heartbeat",
            "scopeId": self.scope,
            "observedAt": self.clock.observed_at_utc(),
            "monotonicNs": str(self.clock.mono_ns()),
            "sequence": 1,
            "units": {"intervalSeconds": "seconds"},
            "coverage": {"heartbeat": True},
        }
        _append_record(self.store, "events", heartbeat)
        state = companion_service_state(self.root, clock=self.clock, records=[heartbeat])
        self.assertEqual(state["state"], "running")

    def test_report_reads_bounded_segments(self) -> None:
        self._write_host_segment(self.wall, 2_000_000)
        window = QueryWindow(self.wall - 10, self.wall + 10)
        payload = build_report_payload(
            window=window,
            state_root=self.root,
            clock=self.clock,
            netdata=NetdataClient(fetch_json=self._fake_netdata),
        )
        self.assertGreaterEqual(payload["recordCount"], 1)
        self.assertIn("spikeMaxRetained", payload["host"]["MemAvailable"])

    def test_host_minimum_and_spike_come_from_selected_evidence(self) -> None:
        self._write_host_segment(self.wall - 5, 500)
        self._write_host_segment(self.wall - 3, 4_000)
        self._write_host_segment(self.wall - 1, 2_000)
        payload = build_report_payload(
            window=QueryWindow(self.wall - 10, self.wall + 10),
            state_root=self.root,
            clock=self.clock,
            netdata=NetdataClient(fetch_json=self._fake_netdata),
        )
        host = payload["host"]["MemAvailable"]
        self.assertEqual(host["min"], 500 * KIB)
        self.assertEqual(payload["runtime"]["hostMemAvailableMinBytes"], 500 * KIB)
        self.assertEqual(host["spikeMaxRetained"], 4_000 * KIB)

    def test_health_only_report_has_no_complete_memory_coverage(self) -> None:
        health = {
            "schemaVersion": SCHEMA_VERSION,
            "kind": "health",
            "collectorSession": new_collector_session(),
            "source": "health.collector",
            "scopeId": self.scope,
            "observedAt": self.clock.observed_at_utc(),
            "monotonicNs": str(self.clock.mono_ns()),
            "sequence": 1,
            "units": {},
        }
        _append_record(self.store, "health", health)
        payload = build_report_payload(
            window=QueryWindow(self.wall - 10, self.wall + 10),
            state_root=self.root,
            clock=self.clock,
            netdata=NetdataClient(fetch_json=self._fake_netdata),
        )
        self.assertEqual(payload["recordCount"], 1)
        host = payload["host"]["MemAvailable"]
        self.assertIsNone(host["mean"])
        self.assertFalse(host["coverage"]["complete"])
        self.assertTrue(payload["partialRange"])

    def test_netdata_unavailable_reported(self) -> None:
        window = QueryWindow(self.wall - 300, self.wall)
        payload = build_report_payload(
            window=window,
            state_root=self.root,
            clock=self.clock,
            netdata=NetdataClient(fetch_json=lambda _url: _raise_netdata_refused()),
        )
        self.assertFalse(payload["netdata"]["available"])

    def test_query_span_limit_negative(self) -> None:
        """REC-61."""
        clock = _clock_at(1_000_000_000.0)
        with self.assertRaises(ReportError):
            resolve_query_window(
                last=None,
                from_iso="2020-01-01T00:00:00.000Z",
                to_iso="2021-06-01T00:00:00.000Z",
                clock=clock,
            )
        with self.assertRaises(ReportError):
            resolve_query_window(last="91d", from_iso=None, to_iso=None, clock=clock)
        window = resolve_query_window(last="30d", from_iso=None, to_iso=None, clock=clock)
        self.assertLessEqual(window.span_s, MAX_QUERY_SPAN_S)

    def test_historical_tier_ambiguity(self) -> None:
        tier, ambiguous, candidates = NetdataClient.pick_tier(3600)
        self.assertTrue(ambiguous)
        self.assertIn(0, candidates)
        self.assertIn(1, candidates)

    def _fake_netdata(self, url: str) -> dict:
        if url.endswith("/charts"):
            return {
                "charts": {
                    "system.memavailable": {"title": "Memory Available"},
                    "system.cpu": {"title": "Total CPU"},
                }
            }
        return {
            "labels": ["time", "average"],
            "data": [[int(self.wall), 1.0]],
            "units": "MiB",
            "view": None,
        }


class MetricStatsMergeRegression(unittest.TestCase):
    def test_merge_preserves_max_spike(self) -> None:
        a = MetricStats(min=10, max=50, sum=100, count=4)
        b = MetricStats(min=5, max=200, sum=50, count=2)
        merged = MetricStats.merge(a, b)
        self.assertEqual(merged.max, 200)


if __name__ == "__main__":
    unittest.main()