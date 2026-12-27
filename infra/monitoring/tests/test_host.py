#!/usr/bin/env python3
"""Unit tests for host fast memory windows and rollups (INF44 T03)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from host import (  # noqa: E402
    ObservedPeakTracker,
    build_meminfo_text,
    detect_counter_resets,
    observe_fast_window,
    observe_slow_counters,
    parse_meminfo,
)
from host_fixtures import observed_slots, rollup_hour, rollup_minute, uniform_slots  # noqa: E402
from records import (  # noqa: E402
    FAST_TICKS_PER_WINDOW,
    FAST_TICK_NS,
    FAST_WINDOW_NS,
    ClockJumpDetector,
    InjectableClock,
    MetricStats,
    build_scope_id,
    encode_record,
    new_collector_session,
)

INSTALLATION_ID = "install-offscreen-test"
BOOT_ID = "boot-host"


def _clock_at_mono_ns(mono_ns: int, wall_s: float = 1_764_000_000.0) -> InjectableClock:
    return InjectableClock(
        wall_seconds=lambda: wall_s,
        monotonic_ns=lambda: mono_ns,
    )


def _window(window_start: int, observations: list, **kwargs: object) -> dict:
    clock = kwargs.pop("clock", _clock_at_mono_ns(window_start + FAST_WINDOW_NS))
    return observe_fast_window(
        window_start_mono_ns=window_start,
        observations=observations,
        clock=clock,
        scope_id=build_scope_id(INSTALLATION_ID, BOOT_ID, "host"),
        collector_session=new_collector_session(),
        sequence=1,
        **kwargs,
    )


def _base_window(window_start: int, mem_kib_sequence: list[dict[str, int]]) -> dict:
    """Five observed slots, slot i reading mem_kib_sequence[i]."""
    return _window(window_start, observed_slots(window_start, dict(enumerate(mem_kib_sequence))))


class ParseMeminfoTest(unittest.TestCase):
    def test_allowlisted_bytes_and_null_absent(self) -> None:
        text = build_meminfo_text(
            {
                "MemTotal": 16_384_000,
                "MemAvailable": 8_000_000,
                "SwapTotal": 0,
            }
        )
        parsed = parse_meminfo(text)
        self.assertEqual(parsed["MemAvailable"], 8_000_000 * 1024)
        self.assertEqual(parsed["SwapTotal"], 0)
        self.assertIsNone(parsed["MemFree"])
        self.assertIsNone(parsed["Dirty"])

    def test_zero_distinct_from_null(self) -> None:
        """REC-16."""
        text = build_meminfo_text({"MemFree": 0, "MemAvailable": 1})
        parsed = parse_meminfo(text)
        self.assertEqual(parsed["MemFree"], 0)
        self.assertIsNone(parsed["Cached"])


class FastWindowTest(unittest.TestCase):
    def test_five_hundred_ms_pulse_captured_by_two_hundred_ms_samples(self) -> None:
        """REC-1."""
        baseline = 4_000_000
        pulse = 1_000_000
        # Slots at 0,200,400,600,800ms: a pulse present at 500-700ms affects the 600ms sample.
        window = _base_window(0, [{"MemAvailable": value} for value in (baseline, baseline, baseline, pulse, baseline)])
        stats = window["metrics"]["MemAvailable"]
        self.assertEqual(stats["min"], pulse * 1024)
        self.assertEqual(stats["max"], baseline * 1024)
        self.assertEqual(window["window"]["observedCount"], FAST_TICKS_PER_WINDOW)
        self.assertFalse(window["window"]["partial"])

    def test_short_intersample_pulse_missed_between_samples(self) -> None:
        """REC-71."""
        # Spike only between 220ms and 280ms: the 200ms and 400ms samples see baseline only.
        window = _base_window(0, [{"MemAvailable": 4_000_000}] * 5)
        stats = window["metrics"]["MemAvailable"]
        self.assertEqual(stats["min"], stats["max"])
        self.assertEqual(stats["max"], 4_000_000 * 1024)

    def test_unobserved_slots_are_missed_and_later_slots_keep_their_values(self) -> None:
        """REC-2."""
        start = 7 * FAST_WINDOW_NS
        observations = observed_slots(start, {0: {"MemAvailable": 100}, 2: {"MemAvailable": 300}, 4: {"MemAvailable": 500}}, offset_ns=5)
        window = _window(start, observations)
        samples = window["samples"]
        self.assertEqual([sample["missed"] for sample in samples], [False, True, False, True, False])
        self.assertEqual(
            [sample["values"]["MemAvailable"] if sample["values"] else None for sample in samples],
            [100 * 1024, None, 300 * 1024, None, 500 * 1024],
        )
        self.assertEqual([int(sample["scheduledMonotonicNs"]) for sample in samples], [start + i * FAST_TICK_NS for i in range(5)])
        self.assertEqual(samples[4]["actualMonotonicNs"], str(start + 4 * FAST_TICK_NS + 5))
        self.assertEqual(window["window"]["observedCount"], 3)
        self.assertTrue(window["window"]["partial"])
        self.assertEqual(window["window"]["partialReason"], "missed_ticks")
        self.assertEqual(window["window"]["endMonotonicNs"], str(start + 4 * FAST_TICK_NS + 5))

    def test_max_intersample_gap_recorded(self) -> None:
        """REC-71."""
        window = _window(0, uniform_slots(0, 100, slots=(0, 1, 3, 4)))
        self.assertEqual(int(window["window"]["maxIntersampleGapNs"]), 2 * FAST_TICK_NS)

    def test_window_without_observations_is_fully_missed(self) -> None:
        """REC-3."""
        window = _window(0, [])
        self.assertEqual(window["window"]["observedCount"], 0)
        self.assertTrue(all(sample["missed"] for sample in window["samples"]))
        self.assertEqual(window["metrics"]["MemAvailable"]["count"], 0)
        encode_record(window)

    def test_wall_clock_jump_metadata_on_window(self) -> None:
        """REC-9."""
        wall = 1_000.0
        clock = InjectableClock(wall_seconds=lambda: wall, monotonic_ns=lambda: 0)
        detector = ClockJumpDetector()
        detector.observe(wall, 0)
        wall = 1_020.0  # 20s jump with mono unchanged
        jumped, delta = detector.observe(wall, 0)
        self.assertTrue(jumped)
        window = _window(0, uniform_slots(0, 100), clock=clock, clock_jump=(jumped, delta))
        self.assertTrue(window.get("clockJump", {}).get("detected"))
        encode_record(window)


class RollupTest(unittest.TestCase):
    def _make_windows(self, start: int, count: int, available_kib: list[int]) -> list[dict]:
        return [
            _base_window(start + index * FAST_WINDOW_NS, [{"MemAvailable": available_kib[index % len(available_kib)]}] * 5)
            for index in range(count)
        ]

    def test_minute_rollup_uses_sum_count_not_mean_of_means(self) -> None:
        """REC-12."""
        # One window with only 2 samples and one with 5: an unweighted mean of means must differ.
        sparse = _window(0, uniform_slots(0, 1000, slots=(0, 1)))
        dense = _base_window(FAST_WINDOW_NS, [{"MemAvailable": 2000}] * 5)
        clock = _clock_at_mono_ns(60 * FAST_WINDOW_NS)
        rollup = rollup_minute(
            [sparse, dense],
            bucket_start_mono_ns=0,
            clock=clock,
            scope_id=build_scope_id(INSTALLATION_ID, BOOT_ID, "host"),
            collector_session=new_collector_session(),
            sequence=10,
        )
        stats = rollup["metrics"]["MemAvailable"]
        expected_sum = sparse["metrics"]["MemAvailable"]["sum"] + dense["metrics"]["MemAvailable"]["sum"]
        expected_count = sparse["metrics"]["MemAvailable"]["count"] + dense["metrics"]["MemAvailable"]["count"]
        self.assertEqual(stats["sum"], expected_sum)
        self.assertEqual(stats["count"], expected_count)
        mean_of_means = (sparse["metrics"]["MemAvailable"]["mean"] + dense["metrics"]["MemAvailable"]["mean"]) / 2
        self.assertNotAlmostEqual(stats["mean"], mean_of_means)
        self.assertAlmostEqual(stats["mean"], expected_sum / expected_count)
        self.assertEqual(rollup["rollup"]["observedWindows"], 2)
        self.assertTrue(rollup["rollup"]["partial"])
        encode_record(rollup)

    def test_hour_rollup_preserves_extrema_and_reports_observed_peaks(self) -> None:
        """REC-12, REC-14."""
        windows = self._make_windows(0, 120, [100, 500, 100, 50])
        clock = _clock_at_mono_ns(3600 * FAST_WINDOW_NS)
        scope = build_scope_id(INSTALLATION_ID, BOOT_ID, "host")
        tracker = ObservedPeakTracker()
        for window in windows:
            tracker.observe_window(window)
        common = {"clock": clock, "scope_id": scope, "collector_session": new_collector_session(), "peak_tracker": tracker}
        minute = rollup_minute(windows[:60], bucket_start_mono_ns=0, sequence=11, **common)
        hour = rollup_hour(windows, bucket_start_mono_ns=0, sequence=12, **common)
        self.assertEqual(minute["metrics"]["MemAvailable"]["max"], 500 * 1024)
        self.assertEqual(hour["metrics"]["MemAvailable"]["max"], 500 * 1024)
        self.assertEqual(hour["metrics"]["MemAvailable"]["min"], 50 * 1024)
        self.assertEqual(hour["peaks"]["observed"]["MemAvailable"], 500 * 1024)
        self.assertEqual(hour["peaks"]["lifetime"], {})

    def test_unequal_sample_counts_preserve_partial_and_coverage(self) -> None:
        """REC-12."""
        full = _base_window(0, [{"MemAvailable": 100}] * 5)
        partial = _window(FAST_WINDOW_NS, uniform_slots(FAST_WINDOW_NS, 100, slots=(0, 3, 4)))
        clock = _clock_at_mono_ns(60 * FAST_WINDOW_NS)
        rollup = rollup_minute(
            [full, partial],
            bucket_start_mono_ns=0,
            clock=clock,
            scope_id=build_scope_id(INSTALLATION_ID, BOOT_ID, "host"),
            collector_session=new_collector_session(),
            sequence=13,
        )
        self.assertTrue(rollup["rollup"]["partial"])
        self.assertLess(rollup["rollup"]["coverage"], 1.0)
        self.assertEqual(rollup["metrics"]["MemAvailable"]["count"], 5 + 3)


class SlowCountersTest(unittest.TestCase):
    def test_counter_reset_detected_on_reboot_smaller_value(self) -> None:
        """REC-15."""
        previous = {"vmstat.oom_kill": 3, "cpu.jiffies": 1_000_000}
        clock = _clock_at_mono_ns(5_000_000_000)
        scope = build_scope_id(INSTALLATION_ID, BOOT_ID, "host")
        record = observe_slow_counters(
            clock=clock,
            scope_id=scope,
            collector_session=new_collector_session(),
            sequence=20,
            vmstat_text="oom_kill 1\n",
            stat_text="cpu  10 0 5 2 0 0 0 0 0 0\n",
            previous_counters=previous,
        )
        self.assertEqual(len(record["counterResets"]), 2)
        names = {entry["name"] for entry in record["counterResets"]}
        self.assertIn("vmstat.oom_kill", names)
        self.assertIn("cpu.jiffies", names)
        encode_record(record)

    def test_detect_counter_resets_negative_guard(self) -> None:
        resets = detect_counter_resets(
            {"a": 10},
            {"a": 12},
            source="test",
        )
        self.assertEqual(resets, [])


class MetricStatsMergeTest(unittest.TestCase):
    def test_merge_never_averages_means(self) -> None:
        """REC-12."""
        a = MetricStats(min=10, max=20, sum=60, count=4)
        b = MetricStats(min=100, max=200, sum=600, count=2)
        merged = MetricStats.merge(a, b)
        self.assertEqual(merged.mean, (60 + 600) / 6)
        wrong_mean_of_means = (a.mean + b.mean) / 2
        self.assertNotAlmostEqual(merged.mean, wrong_mean_of_means)


if __name__ == "__main__":
    unittest.main()