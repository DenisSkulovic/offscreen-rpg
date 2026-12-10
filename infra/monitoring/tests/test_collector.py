#!/usr/bin/env python3
"""Unit tests for monitoring collector scheduling (INF44 T04)."""

from __future__ import annotations

import json
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Callable

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))

from collector import (  # noqa: E402
    CollectorConfig,
    HEARTBEAT_INTERVAL_S,
    MonotonicWorker,
    MonitoringCollector,
    RuntimeExtensionStatus,
    WORKER_ERROR_RUNTIME,
    try_import_runtime_module,
)
from export import run_export  # noqa: E402
from host import build_meminfo_text  # noqa: E402
from processes import FakeProcRoot  # noqa: E402
from records import FAST_TICK_NS, FAST_WINDOW_NS, InjectableClock, build_scope_id  # noqa: E402
from report import NetdataClient, QueryWindow, build_report_payload  # noqa: E402
from storage import PRIVATE_DIR_MODE, read_all_complete_records  # noqa: E402

FAST_TICK_S = FAST_TICK_NS / 1_000_000_000
INSTALLATION_ID = "install-offscreen-test"


def _stat_line(pid: int, comm: str, *, starttime: int = 42_000, rss: int = 512) -> bytes:
    tail = f"S 1 0 0 0 0 0 0 0 0 100 50 0 0 0 0 0 0 {starttime} 0 {rss}"
    return f"{pid} ({comm}) {tail}\n".encode("utf-8")


def _proc_bundle(pid: int, comm: str, **kwargs: object) -> dict[str, bytes]:
    starttime = int(kwargs.get("starttime", 42_000))
    rss_kib = int(kwargs.get("rss_kib", 1000))
    cmdline = kwargs.get("cmdline", b"node\x00")
    if not isinstance(cmdline, (bytes, bytearray)):
        cmdline = b"node\x00"
    return {
        "stat": _stat_line(pid, comm, starttime=starttime),
        "status": f"VmRSS:\t{rss_kib} kB\nVmHWM:\t{rss_kib} kB\nThreads:\t1\n".encode(),
        "io": b"read_bytes:\t1\nwrite_bytes:\t2\n",
        "cgroup": b"0::/user.slice\n",
        "cmdline": bytes(cmdline),
        "exe": b"/usr/bin/node\n",
        "smaps_rollup": b"Pss:\t64 kB\n",
    }


def _private_dir() -> Path:
    path = Path(tempfile.mkdtemp(prefix="offscreen-collector-state-"))
    path.chmod(PRIVATE_DIR_MODE)
    return path


class FakeClock:
    def __init__(self) -> None:
        self._mono_ns = 0
        self.boot_id = "boot-collector-test"

    def advance(self, seconds: float) -> None:
        self._mono_ns += int(seconds * 1_000_000_000)

    def clock(self) -> InjectableClock:
        return InjectableClock(
            boot_id=self.boot_id,
            wall_seconds=lambda: 1_764_000_000.0 + self._mono_ns / 1e9,
            monotonic_ns=lambda: self._mono_ns,
        )


def _collector(
    *,
    proc: FakeProcRoot | None = None,
    mem_kib: int = 8_000_000,
    max_ticks: int = 50,
    clock: FakeClock | None = None,
    sleep: Callable[[float], None] | None = None,
) -> tuple[MonitoringCollector, FakeClock, Path]:
    state_root = _private_dir()
    config = CollectorConfig(
        installation_id=INSTALLATION_ID,
        state_root=str(state_root),
        enable_optional_pss=True,
        mem_available_suspend_bytes=4 * 1024 * 1024 * 1024,
    )
    fake_clock = clock or FakeClock()
    proc_fixture = proc or FakeProcRoot({1000: _proc_bundle(1000, "node")})

    def advance_sleep(_duration: float) -> None:
        fake_clock.advance(FAST_TICK_S)

    collector = MonitoringCollector(
        config,
        clock=fake_clock.clock(),
        proc=proc_fixture,
        store=__import__("storage").RecordStore(
            state_root,
            build_scope_id(INSTALLATION_ID, fake_clock.boot_id),
            fake_clock.clock(),
            create_root=True,
        ),
        read_meminfo=lambda: build_meminfo_text({"MemAvailable": mem_kib}),
        read_self_status=lambda: "VmRSS:\t2048 kB\n",
        read_boot_text=lambda: "boot-collector-test\n",
        sleep=sleep or advance_sleep,
        mono=lambda: fake_clock._mono_ns / 1e9,
        collector_pid=9001,
    )
    collector.run_until(max_ticks=max_ticks)
    return collector, fake_clock, state_root


class MonotonicWorkerTest(unittest.TestCase):
    def test_no_overlapping_in_flight(self) -> None:
        inflight = {"active": False}

        def work() -> None:
            self.assertFalse(inflight["active"])
            inflight["active"] = True

        worker = MonotonicWorker("demo", 1.0, work)
        worker.schedule_start(0.0)
        worker.begin(0.0)
        self.assertTrue(worker.overlapped())
        worker.run()
        worker.complete()
        self.assertFalse(worker.overlapped())

    def test_overrun_skips_catch_up(self) -> None:
        calls: list[float] = []

        worker = MonotonicWorker("demo", 5.0, lambda: calls.append(worker._next_deadline_s))
        worker.schedule_start(0.0)
        worker.begin(0.0)
        worker.run()
        worker.complete()
        worker.begin(20.0)
        self.assertEqual(worker._skipped_overruns, 1)
        self.assertGreaterEqual(worker._next_deadline_s, 20.0)


class CollectorSchedulingTest(unittest.TestCase):
    def test_heartbeat_every_five_seconds(self) -> None:
        collector, _, _ = _collector(max_ticks=300)
        self.assertGreaterEqual(collector.state.heartbeats, 2)

    def test_worker_exception_records_gap(self) -> None:
        state_root = _private_dir()
        config = CollectorConfig(
            installation_id=INSTALLATION_ID,
            state_root=str(state_root),
        )
        fake_clock = FakeClock()

        def failing_snapshot() -> None:
            raise RuntimeError("injected snapshot failure")

        collector = MonitoringCollector(
            config,
            clock=fake_clock.clock(),
            proc=FakeProcRoot({1001: _proc_bundle(1001, "node")}),
            store=__import__("storage").RecordStore(
                state_root,
                build_scope_id(INSTALLATION_ID, fake_clock.boot_id),
                fake_clock.clock(),
                create_root=True,
            ),
            read_meminfo=lambda: build_meminfo_text({"MemAvailable": 8_000_000}),
            read_self_status=lambda: "VmRSS:\t1024 kB\n",
            sleep=lambda _: fake_clock.advance(FAST_TICK_S),
            mono=lambda: fake_clock._mono_ns / 1e9,
            collector_pid=9001,
        )
        collector._workers[0].callback = failing_snapshot  # type: ignore[method-assign]
        collector.run_until(max_ticks=40)
        self.assertTrue(any("process-fast" in gap for gap in collector.state.worker_gaps))
        event_paths = list(state_root.glob("events-*.jsonl"))
        error_codes = set()
        for path in event_paths:
            for record in read_all_complete_records(path):
                coverage = record.get("coverage", {})
                if coverage.get("workerGap"):
                    error_codes.add(coverage.get("errorCode"))
        self.assertIn(WORKER_ERROR_RUNTIME, error_codes)

    def test_stop_flush_persists_records(self) -> None:
        collector, _, state_root = _collector(max_ticks=80)
        paths = list(state_root.glob("process-*.jsonl"))
        self.assertTrue(paths)
        records = list(read_all_complete_records(paths[0]))
        self.assertGreater(len(records), 0)

    def test_low_memory_suspends_optional_pss(self) -> None:
        low_mem_kib = 1_000_000  # below 4GiB threshold
        collector, _, state_root = _collector(mem_kib=low_mem_kib, max_ticks=600)
        self.assertTrue(collector.state.heartbeats >= 1)
        event_paths = list(state_root.glob("events-*.jsonl"))
        suspended = False
        for path in event_paths:
            for record in read_all_complete_records(path):
                coverage = record.get("coverage", {})
                if coverage.get("optionalPssSuspended"):
                    suspended = True
        self.assertTrue(suspended or collector._optional_pss_suspended)

    def test_runtime_extension_missing_is_unsupported_not_fatal(self) -> None:
        module, status = try_import_runtime_module()
        if module is None:
            self.assertEqual(status, RuntimeExtensionStatus.UNSUPPORTED)
        collector, _, _ = _collector(max_ticks=20)
        self.assertIn(
            collector.state.runtime_status,
            {RuntimeExtensionStatus.UNSUPPORTED, RuntimeExtensionStatus.SUPPORTED},
        )

    def test_config_read_once(self) -> None:
        state_root = _private_dir()
        config_path = state_root / "collector.json"
        config_path.write_text(
            json.dumps(
                {
                    "installationId": INSTALLATION_ID,
                    "stateRoot": str(state_root),
                    "enableOptionalPss": False,
                }
            ),
            encoding="utf-8",
        )
        first = CollectorConfig.load_once(config_path)
        config_path.write_text(
            json.dumps(
                {
                    "installationId": "mutated",
                    "stateRoot": str(state_root),
                }
            ),
            encoding="utf-8",
        )
        self.assertEqual(first.installation_id, INSTALLATION_ID)
        self.assertFalse(first.enable_optional_pss)


class CollectorCoverageTest(unittest.TestCase):
    def test_status_record_includes_storage_and_rss(self) -> None:
        _, _, state_root = _collector(max_ticks=1200)
        health_paths = list(state_root.glob("health-*.jsonl"))
        self.assertTrue(health_paths)
        found = False
        for record in read_all_complete_records(health_paths[0]):
            if record.get("kind") == "health":
                self.assertIn("storage", record)
                self.assertIsNotNone(record["collector"].get("rssBytes"))
                found = True
        self.assertTrue(found)

    def test_no_secret_argv_in_persisted_streams(self) -> None:
        secret = "collector-secret-abc"
        proc = FakeProcRoot(
            {
                2000: {
                    **_proc_bundle(2000, "node", cmdline=f"node\x00{secret}\x00".encode("utf-8")),
                }
            }
        )
        _, _, state_root = _collector(proc=proc, max_ticks=200)
        for path in state_root.glob("*.jsonl"):
            text = path.read_text(encoding="utf-8")
            self.assertNotIn(secret, text)


class HostCadenceCollectorTest(unittest.TestCase):
    def test_fast_raw_windows_while_slow_process_cycle_runs(self) -> None:
        fake_clock = FakeClock()
        state_root = _private_dir()
        config = CollectorConfig(
            installation_id=INSTALLATION_ID,
            state_root=str(state_root),
        )
        slow_ran = {"count": 0}

        def slow_snapshot() -> None:
            slow_ran["count"] += 1
            fake_clock.advance(2.0)

        collector = MonitoringCollector(
            config,
            clock=fake_clock.clock(),
            proc=FakeProcRoot({1001: _proc_bundle(1001, "node")}),
            store=__import__("storage").RecordStore(
                state_root,
                build_scope_id(INSTALLATION_ID, fake_clock.boot_id),
                fake_clock.clock(),
                create_root=True,
            ),
            read_meminfo=lambda: build_meminfo_text({"MemAvailable": 8_000_000}),
            read_self_status=lambda: "VmRSS:\t1024 kB\n",
            sleep=lambda _: fake_clock.advance(FAST_TICK_S),
            mono=lambda: fake_clock._mono_ns / 1e9,
            collector_pid=9001,
        )
        for worker in collector._workers:
            if worker.name == "process-fast":
                worker.callback = slow_snapshot  # type: ignore[method-assign]
        collector.run_until(max_ticks=400)
        self.assertGreaterEqual(slow_ran["count"], 1)
        fast_paths = list(state_root.glob("fast-raw-*.jsonl"))
        self.assertTrue(fast_paths)
        host_windows = [
            record
            for path in fast_paths
            for record in read_all_complete_records(path)
            if record.get("source") == "host-fast-meminfo"
        ]
        self.assertGreater(len(host_windows), 2)

    def test_slow_workers_never_overlap(self) -> None:
        fake_clock = FakeClock()
        state_root = _private_dir()
        config = CollectorConfig(
            installation_id=INSTALLATION_ID,
            state_root=str(state_root),
        )
        overlapped: list[str] = []

        def make_slow(name: str) -> Callable[[], None]:
            def run() -> None:
                active = [worker.name for worker in collector._workers if worker.overlapped()]
                if len(active) > 1:
                    overlapped.append(":".join(active))
                fake_clock.advance(0.05)

            return run

        collector = MonitoringCollector(
            config,
            clock=fake_clock.clock(),
            proc=FakeProcRoot({1001: _proc_bundle(1001, "node")}),
            store=__import__("storage").RecordStore(
                state_root,
                build_scope_id(INSTALLATION_ID, fake_clock.boot_id),
                fake_clock.clock(),
                create_root=True,
            ),
            read_meminfo=lambda: build_meminfo_text({"MemAvailable": 8_000_000}),
            read_self_status=lambda: "VmRSS:\t1024 kB\n",
            sleep=lambda _: fake_clock.advance(FAST_TICK_S),
            mono=lambda: fake_clock._mono_ns / 1e9,
            collector_pid=9001,
        )
        for worker in collector._workers:
            if worker.name.startswith("process") or worker.name == "host-slow":
                worker.callback = make_slow(worker.name)  # type: ignore[method-assign]
        collector.run_until(max_ticks=200)
        self.assertEqual(overlapped, [])

    def test_missed_fast_deadline_skips_without_catchup_burst(self) -> None:
        fake_clock = FakeClock()
        state_root = _private_dir()
        config = CollectorConfig(
            installation_id=INSTALLATION_ID,
            state_root=str(state_root),
        )
        collector = MonitoringCollector(
            config,
            clock=fake_clock.clock(),
            proc=FakeProcRoot({}),
            store=__import__("storage").RecordStore(
                state_root,
                build_scope_id(INSTALLATION_ID, fake_clock.boot_id),
                fake_clock.clock(),
                create_root=True,
            ),
            read_meminfo=lambda: build_meminfo_text({"MemAvailable": 8_000_000}),
            read_self_status=lambda: "VmRSS:\t512 kB\n",
            sleep=lambda _: fake_clock.advance(FAST_TICK_S * 3),
            mono=lambda: fake_clock._mono_ns / 1e9,
            collector_pid=9001,
        )
        collector.run_until(max_ticks=30)
        fast_paths = list(state_root.glob("fast-raw-*.jsonl"))
        self.assertTrue(fast_paths)
        partial = False
        for path in fast_paths:
            for record in read_all_complete_records(path):
                if record.get("source") != "host-fast-meminfo":
                    continue
                window = record.get("window", {})
                if window.get("partial"):
                    partial = True
                self.assertLessEqual(
                    int(window.get("observedCount", 0)),
                    5,
                )
        self.assertTrue(partial)

    def test_status_records_actual_pid(self) -> None:
        _, _, state_root = _collector(max_ticks=6000)
        health_paths = list(state_root.glob("health-*.jsonl"))
        self.assertTrue(health_paths)
        for record in read_all_complete_records(health_paths[0]):
            if record.get("kind") == "health":
                self.assertEqual(record["collector"]["pid"], 9001)


W = 5 * FAST_WINDOW_NS  # an aligned window start on the monotonic axis
MS = 1_000_000


def _netdata_refused(_url: str) -> dict:
    raise OSError("refused")


class _Meminfo:
    """Counts reads; read n returns MemAvailable (n + 1) * 1000 KiB."""

    def __init__(self) -> None:
        self.reads = 0

    def __call__(self) -> str:
        self.reads += 1
        return build_meminfo_text({"MemAvailable": self.reads * 1000})


class FastCollectionTest(unittest.TestCase):
    """The real collector driven by an injected monotonic clock, one scheduler visit at a time."""

    def setUp(self) -> None:
        self.clock = FakeClock()
        self.meminfo = _Meminfo()
        self.state_root = _private_dir()
        self.collector = MonitoringCollector(
            CollectorConfig(installation_id=INSTALLATION_ID, state_root=str(self.state_root)),
            clock=self.clock.clock(),
            proc=FakeProcRoot({}),
            store=__import__("storage").RecordStore(
                self.state_root,
                build_scope_id(INSTALLATION_ID, self.clock.boot_id),
                self.clock.clock(),
                create_root=True,
            ),
            read_meminfo=self.meminfo,
            read_self_status=lambda: "VmRSS:\t512 kB\n",
            mono=lambda: self.clock._mono_ns / 1e9,
            collector_pid=9001,
        )

    def visit(self, *mono_ns: int) -> None:
        for value in mono_ns:
            self.clock._mono_ns = value
            self.collector._maybe_fast_tick()

    def records(self, prefix: str) -> list[dict]:
        self.collector.shutdown()
        found = [
            record
            for path in sorted(self.state_root.glob(f"{prefix}-*.jsonl"))
            for record in read_all_complete_records(path)
            if record.get("kind") in ("host_window", "host_rollup")
        ]
        return sorted(found, key=lambda record: int((record.get("window") or record.get("rollup"))["startMonotonicNs"]))

    @staticmethod
    def values(window: dict) -> list:
        return [sample["values"]["MemAvailable"] // 1024 if sample["values"] else None for sample in window["samples"]]

    def test_all_five_eligible_slots_are_observed(self) -> None:
        visits = [W + slot * FAST_TICK_NS + 3 * MS for slot in range(5)]
        self.visit(*visits)
        [window] = self.records("fast-raw")
        self.assertEqual(self.meminfo.reads, 5)
        self.assertEqual(window["window"]["observedCount"], 5)
        self.assertFalse(window["window"]["partial"])
        self.assertEqual([int(sample["scheduledMonotonicNs"]) for sample in window["samples"]], [W + slot * FAST_TICK_NS for slot in range(5)])
        self.assertEqual([int(sample["actualMonotonicNs"]) for sample in window["samples"]], visits)
        self.assertEqual(self.values(window), [1000, 2000, 3000, 4000, 5000])

    def test_missed_interior_slot_keeps_later_values_in_their_slots(self) -> None:
        late = W + 2 * FAST_TICK_NS + 150 * MS  # past the 100ms grace: missed, not read
        self.visit(W, W + FAST_TICK_NS, late, W + 3 * FAST_TICK_NS, W + 4 * FAST_TICK_NS)
        [window] = self.records("fast-raw")
        self.assertEqual(self.meminfo.reads, 4)
        self.assertEqual(self.values(window), [1000, 2000, None, 3000, 4000])
        self.assertEqual([sample["missed"] for sample in window["samples"]], [False, False, True, False, False])
        self.assertTrue(window["window"]["partial"])

    def test_repeated_visits_to_one_slot_read_once(self) -> None:
        self.visit(W, W + 1 * MS, W + 50 * MS, W + 99 * MS, W + 199 * MS)
        self.assertEqual(self.meminfo.reads, 1)
        # Low-memory admission uses the latest real observation, without another read.
        self.assertEqual(self.collector._mem_available_bytes(), 1000 * 1024)
        self.assertEqual(self.meminfo.reads, 1)
        [window] = self.records("fast-raw")
        self.assertEqual(self.values(window), [1000, None, None, None, None])

    def test_large_gap_advances_directly_without_catch_up(self) -> None:
        resumed = W + 3 * 3600 * FAST_WINDOW_NS + 7 * FAST_WINDOW_NS
        self.visit(W, resumed + 2 * FAST_TICK_NS + 1 * MS, resumed + 3 * FAST_TICK_NS)
        windows = self.records("fast-raw")
        self.assertEqual(self.meminfo.reads, 3)
        self.assertEqual([int(window["window"]["startMonotonicNs"]) for window in windows], [W, resumed])
        self.assertEqual(self.values(windows[0]), [1000, None, None, None, None])
        self.assertEqual(self.values(windows[1]), [None, None, 2000, 3000, None])
        self.assertTrue(all(window["window"]["partial"] for window in windows))

    def test_boundary_windows_join_their_own_buckets_once(self) -> None:
        # Start partway through hour 0 / minute 59; cross into hour 1 / minute 60.
        starts = [3598, 3599, 3600, 3601]
        slots_by_window = {3598: range(5), 3599: (0, 1, 2), 3600: range(5), 3601: (4,)}
        for second in starts:
            base = second * FAST_WINDOW_NS
            self.visit(*(base + slot * FAST_TICK_NS for slot in slots_by_window[second]))
        minutes = self.records("fast-minute")
        hours = [record for path in sorted(self.state_root.glob("fast-hour-*.jsonl")) for record in read_all_complete_records(path)]
        hours.sort(key=lambda record: int(record["rollup"]["startMonotonicNs"]))
        for tier, width_s, first_bucket_s in ((minutes, 60, 3540), (hours, 3600, 0)):
            self.assertEqual([int(r["rollup"]["startMonotonicNs"]) for r in tier], [first_bucket_s * FAST_WINDOW_NS, 3600 * FAST_WINDOW_NS])
            self.assertEqual([r["rollup"]["observedWindows"] for r in tier], [2, 2])
            self.assertEqual([r["metrics"]["MemAvailable"]["count"] for r in tier], [8, 6])
            self.assertTrue(all(r["rollup"]["partial"] for r in tier))
            self.assertEqual([r["rollup"]["expectedWindows"] for r in tier], [width_s, width_s])
        self.assertEqual(self.meminfo.reads, 14)

    def test_gap_over_several_buckets_keeps_the_new_bucket(self) -> None:
        resumed = 3 * 3600 * FAST_WINDOW_NS + 125 * FAST_WINDOW_NS
        self.visit(W, resumed)
        minutes = self.records("fast-minute")
        self.assertEqual(
            [(int(r["rollup"]["startMonotonicNs"]), r["rollup"]["observedWindows"], r["metrics"]["MemAvailable"]["max"] // 1024) for r in minutes],
            [(0, 1, 1000), (3 * 3600 * FAST_WINDOW_NS + 120 * FAST_WINDOW_NS, 1, 2000)],
        )

    def test_shutdown_flushes_active_window_and_rollups(self) -> None:
        self.visit(W, W + FAST_TICK_NS)
        [window] = self.records("fast-raw")
        self.assertEqual(window["window"]["observedCount"], 2)
        for prefix in ("fast-minute", "fast-hour"):
            records = [r for path in self.state_root.glob(f"{prefix}-*.jsonl") for r in read_all_complete_records(path)]
            self.assertEqual([r["rollup"]["observedWindows"] for r in records], [1])
            self.assertEqual(records[0]["metrics"]["MemAvailable"]["count"], 2)


    def delay_previous_window_flush(self, delay_ns: int) -> None:
        """Advance the clock while the previous raw window is written: blocking storage work in a flush."""
        store = self.collector._store
        append = store.append_locked

        def slow_append(writer, record):
            if record.get("kind") == "host_window" and record.get("source") == "host-fast-meminfo":
                self.clock._mono_ns += delay_ns
            return append(writer, record)

        store.append_locked = slow_append

    def gap_records(self) -> list[dict]:
        return [
            record
            for path in sorted(self.state_root.glob("events-*.jsonl"))
            for record in read_all_complete_records(path)
            if (record.get("coverage") or {}).get("fastMemoryGap")
        ]

    def test_flush_delay_past_the_grace_leaves_the_slot_missed(self) -> None:
        nxt = W + FAST_WINDOW_NS
        self.visit(W, W + FAST_TICK_NS, W + 2 * FAST_TICK_NS)
        self.delay_previous_window_flush(150 * MS)
        self.visit(nxt + 10 * MS)  # closes W; the clock is then nxt + 160ms, past slot 0's grace
        self.assertEqual(self.meminfo.reads, 3)
        self.visit(nxt + FAST_TICK_NS + 5 * MS)
        windows = self.records("fast-raw")
        self.assertEqual([int(w["window"]["startMonotonicNs"]) for w in windows], [W, nxt])
        self.assertEqual(self.values(windows[1]), [None, 4000, None, None, None])
        self.assertEqual(int(windows[1]["samples"][1]["actualMonotonicNs"]), nxt + FAST_TICK_NS + 5 * MS)
        self.assertEqual(self.meminfo.reads, 4)
        self.assertEqual(self.gap_records(), [])

    def test_flush_delay_across_a_slot_boundary_reads_in_the_current_slot(self) -> None:
        nxt = W + FAST_WINDOW_NS
        self.visit(W, W + FAST_TICK_NS, W + 2 * FAST_TICK_NS)
        self.delay_previous_window_flush(250 * MS)
        self.visit(nxt + 10 * MS)  # read happens at nxt + 260ms: slot 1, 60ms after its schedule
        windows = self.records("fast-raw")
        self.assertEqual(self.meminfo.reads, 4)
        self.assertEqual(self.values(windows[1]), [None, 4000, None, None, None])
        sample = windows[1]["samples"][1]
        self.assertEqual(int(sample["scheduledMonotonicNs"]), nxt + FAST_TICK_NS)
        self.assertEqual(int(sample["actualMonotonicNs"]), nxt + 260 * MS)
        self.assertEqual(self.gap_records(), [])

    def test_flush_delay_across_a_whole_window_starts_the_later_window(self) -> None:
        later = W + 2 * FAST_WINDOW_NS
        self.visit(W, W + FAST_TICK_NS, W + 2 * FAST_TICK_NS)
        self.delay_previous_window_flush(FAST_WINDOW_NS + 250 * MS)
        self.visit(W + FAST_WINDOW_NS + 10 * MS)  # read happens at later + 260ms
        windows = self.records("fast-raw")
        self.assertEqual([int(w["window"]["startMonotonicNs"]) for w in windows], [W, later])
        self.assertEqual(self.values(windows[1]), [None, 4000, None, None, None])
        sample = windows[1]["samples"][1]
        self.assertEqual(int(sample["scheduledMonotonicNs"]), later + FAST_TICK_NS)
        self.assertEqual(int(sample["actualMonotonicNs"]), later + 260 * MS)
        self.assertEqual(self.meminfo.reads, 4)
        [gap] = self.gap_records()
        self.assertEqual(gap["coverage"]["missingStartMonotonicNs"], str(W + FAST_WINDOW_NS))
        self.assertEqual(gap["coverage"]["missingEndMonotonicNs"], str(later))
        self.assertEqual(gap["coverage"]["skippedWindows"], 1)

    def test_skipped_whole_windows_are_one_disclosed_gap(self) -> None:
        resumed = W + 3 * 3600 * FAST_WINDOW_NS + 7 * FAST_WINDOW_NS
        self.visit(*(W + slot * FAST_TICK_NS for slot in range(5)))
        self.visit(*(resumed + slot * FAST_TICK_NS + 2 * MS for slot in range(5)))
        windows = self.records("fast-raw")
        self.assertEqual(self.meminfo.reads, 10)
        self.assertEqual([int(w["window"]["startMonotonicNs"]) for w in windows], [W, resumed])
        self.assertEqual([w["window"]["observedCount"] for w in windows], [5, 5])

        [gap] = self.gap_records()
        skipped = (resumed - W - FAST_WINDOW_NS) // FAST_WINDOW_NS
        self.assertEqual(gap["kind"], "coverage")
        self.assertEqual(gap["schemaVersion"], 1)
        self.assertEqual(gap["source"], "collector.host")
        self.assertEqual(gap["scopeId"], windows[1]["scopeId"])
        self.assertEqual(gap["collectorSession"], self.collector.session)
        self.assertEqual(
            gap["coverage"],
            {
                "fastMemoryGap": True,
                "reason": "fast_memory_scheduling_gap",
                "missingStartMonotonicNs": str(W + FAST_WINDOW_NS),
                "missingEndMonotonicNs": str(resumed),
                "skippedWindows": skipped,
            },
        )

        wall = lambda mono_ns: 1_764_000_000.0 + mono_ns / 1e9  # noqa: E731 (FakeClock wall axis)
        query = QueryWindow(wall(W) - 10, wall(resumed) + 10)
        report_clock = self.clock.clock()
        payload = build_report_payload(
            window=query,
            state_root=self.state_root,
            clock=report_clock,
            netdata=NetdataClient(fetch_json=_netdata_refused),
        )
        self.assertEqual(
            payload["gaps"],
            [
                {
                    "reason": "fast_memory_scheduling_gap",
                    "scopeId": gap["scopeId"],
                    "collectorSession": gap["collectorSession"],
                    "observedAt": gap["observedAt"],
                    "missingStartMonotonicNs": str(W + FAST_WINDOW_NS),
                    "missingEndMonotonicNs": str(resumed),
                    "skippedWindows": skipped,
                }
            ],
        )
        self.assertTrue(payload["partialRange"])
        self.assertEqual(payload["host"]["MemAvailable"]["coverage"]["selectedRecords"]["raw"], 2)
        self.assertEqual(payload["host"]["MemAvailable"]["count"], 10)

        out = Path(tempfile.mkdtemp(prefix="offscreen-export-parent-")) / "incident"
        run_export(window=query, state_root=self.state_root, out_dir=out, clock=report_clock, repo_root=None)
        events = [json.loads(line) for line in (out / "events.jsonl").read_text(encoding="utf-8").splitlines()]
        self.assertEqual([e["coverage"] for e in events if (e.get("coverage") or {}).get("fastMemoryGap")], [gap["coverage"]])
        manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
        self.assertNotIn("collector.host", manifest["partialSources"]["unknownSources"])

def _collector_on_state(
    state_root: Path,
    *,
    config: CollectorConfig | None = None,
    max_ticks: int,
    mem_kib: int = 8_000_000,
) -> tuple[MonitoringCollector, Path]:
    cfg = config or CollectorConfig(
        installation_id=INSTALLATION_ID,
        state_root=str(state_root),
        enable_optional_pss=True,
        mem_available_suspend_bytes=4 * 1024 * 1024 * 1024,
    )
    fake_clock = FakeClock()
    proc_fixture = FakeProcRoot({1000: _proc_bundle(1000, "node")})
    collector = MonitoringCollector(
        cfg,
        clock=fake_clock.clock(),
        proc=proc_fixture,
        store=__import__("storage").RecordStore(
            state_root,
            build_scope_id(INSTALLATION_ID, fake_clock.boot_id),
            fake_clock.clock(),
            create_root=True,
        ),
        read_meminfo=lambda: build_meminfo_text({"MemAvailable": mem_kib, "MemTotal": mem_kib}),
        read_self_status=lambda: "VmRSS:\t2048 kB\n",
        read_boot_text=lambda: "boot-collector-test\n",
        sleep=lambda _: fake_clock.advance(FAST_TICK_S),
        mono=lambda: fake_clock._mono_ns / 1e9,
        collector_pid=9001,
    )
    collector.run_until(max_ticks=max_ticks)
    return collector, state_root


class CollectorCompositionProofTest(unittest.TestCase):
    def test_restart_distinct_session_preserves_prior_records(self) -> None:
        state_root = _private_dir()
        first, _ = _collector_on_state(state_root, max_ticks=1200)
        second, _ = _collector_on_state(state_root, max_ticks=1200)
        self.assertNotEqual(first.session, second.session)

        sessions: set[str] = set()
        host_windows: list[dict] = []
        for path in state_root.glob("*.jsonl"):
            for record in read_all_complete_records(path):
                if "collectorSession" in record:
                    sessions.add(str(record["collectorSession"]))
                if record.get("kind") == "host_window" and record.get("source") == "host-fast-meminfo":
                    host_windows.append(record)

        self.assertIn(first.session, sessions)
        self.assertIn(second.session, sessions)
        self.assertGreater(len(host_windows), 2)
        sample = host_windows[0]
        self.assertEqual(sample["schemaVersion"], 1)
        self.assertIn(":", sample["scopeId"])
        self.assertIn("boot-collector-test", sample["scopeId"])
        window = sample["window"]
        self.assertEqual(int(window.get("scheduledCount", 0)), 5)
        self.assertGreaterEqual(len(sample.get("samples", [])), 1)
        mem_metrics = sample.get("metrics", {}).get("MemAvailable", {})
        self.assertIn("max", mem_metrics)
        self.assertIn("count", mem_metrics)

    def test_runtime_unavailable_host_collection_continues(self) -> None:
        state_root = _private_dir()
        config = CollectorConfig(
            installation_id=INSTALLATION_ID,
            state_root=str(state_root),
            enable_runtime_extension=True,
            docker_context="",
            kubeconfig_path="",
        )
        collector, _ = _collector_on_state(state_root, config=config, max_ticks=200)
        self.assertEqual(collector.state.runtime_status, RuntimeExtensionStatus.UNSUPPORTED)
        host_windows = [
            record
            for path in state_root.glob("fast-raw-*.jsonl")
            for record in read_all_complete_records(path)
            if record.get("kind") == "host_window"
        ]
        self.assertGreater(len(host_windows), 0)

    def test_sigterm_entrypoint_flushes_host_windows(self) -> None:
        import signal
        import subprocess
        import time

        state_root = Path(tempfile.mkdtemp(prefix="offscreen-collector-sigterm-"))
        state_root.chmod(PRIVATE_DIR_MODE)
        config_path = state_root / "operator.json"
        config_path.write_text(
            json.dumps(
                {
                    "installationId": INSTALLATION_ID,
                    "stateRoot": str(state_root),
                }
            ),
            encoding="utf-8",
        )
        entrypoint = MONITORING_ROOT / "collector.py"
        proc = subprocess.Popen(
            [
                sys.executable,
                str(entrypoint),
                "--config",
                str(config_path),
                "--fixture",
            ],
            cwd=MONITORING_ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
        )
        time.sleep(2.5)
        proc.send_signal(signal.SIGTERM)
        rc = proc.wait(timeout=15)
        self.assertEqual(rc, 0, proc.stderr.read() if proc.stderr else "")
        windows = [
            record
            for path in state_root.glob("fast-raw-*.jsonl")
            for record in read_all_complete_records(path)
            if record.get("kind") == "host_window"
        ]
        self.assertGreater(len(windows), 0)


if __name__ == "__main__":
    unittest.main()