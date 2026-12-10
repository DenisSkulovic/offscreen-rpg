"""Host fixtures: explicit slot observations and rollups through the production bucket."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Iterable, Mapping, Optional

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))

from host import FastSample, ObservedPeakTracker, RollupBucket, build_meminfo_text, parse_meminfo  # noqa: E402
from records import FAST_TICK_NS, InjectableClock, ROLLUP_HOUR_NS, ROLLUP_MINUTE_NS  # noqa: E402


def observed_slots(
    window_start_ns: int,
    kib_by_slot: Mapping[int, Mapping[str, int]],
    *,
    offset_ns: int = 0,
) -> list[FastSample]:
    """One successful observation per listed slot, read offset_ns after its scheduled time."""
    return [
        FastSample(
            scheduled_mono_ns=window_start_ns + slot * FAST_TICK_NS,
            actual_mono_ns=window_start_ns + slot * FAST_TICK_NS + offset_ns,
            values=parse_meminfo(build_meminfo_text(kib)),
        )
        for slot, kib in sorted(kib_by_slot.items())
    ]


def uniform_slots(window_start_ns: int, mem_available_kib: int, slots: Iterable[int] = range(5)) -> list[FastSample]:
    return observed_slots(window_start_ns, {slot: {"MemAvailable": mem_available_kib} for slot in slots})


def _rollup(
    windows: list[Mapping[str, Any]],
    *,
    bucket_start_mono_ns: int,
    width_ns: int,
    label: str,
    clock: InjectableClock,
    scope_id: str,
    collector_session: str,
    sequence: int,
    peak_tracker: Optional[ObservedPeakTracker] = None,
) -> dict[str, Any]:
    bucket = RollupBucket(start_ns=bucket_start_mono_ns, width_ns=width_ns, label=label)
    for window in windows:
        bucket.add(window)
    return bucket.record(
        clock=clock,
        scope_id=scope_id,
        collector_session=collector_session,
        sequence=sequence,
        peak_tracker=peak_tracker,
    )


def rollup_minute(windows: list[Mapping[str, Any]], **kwargs: Any) -> dict[str, Any]:
    return _rollup(windows, width_ns=ROLLUP_MINUTE_NS, label="minute", **kwargs)


def rollup_hour(windows: list[Mapping[str, Any]], **kwargs: Any) -> dict[str, Any]:
    return _rollup(windows, width_ns=ROLLUP_HOUR_NS, label="hour", **kwargs)
