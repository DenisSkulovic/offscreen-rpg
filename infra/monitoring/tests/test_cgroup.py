#!/usr/bin/env python3
"""Unit tests for read-only nested cgroup peaks (INF45 T03)."""

from __future__ import annotations

import json
import os
import subprocess
import unittest.mock
import sys
import tempfile
import time
import unittest
from pathlib import Path

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from docker_fixtures import FakeDocker, WORKER, kind_node  # noqa: E402
from records import InjectableClock, new_collector_session  # noqa: E402
from runtime import (  # noqa: E402
    CommandOutcome,
    DockerEndpoint,
    KindInventory,
    KindNode,
    RuntimeConfig,
    run_bounded_command,
)
from kube import (  # noqa: E402
    CGROUP_PROBE_SCRIPT,
    CgroupCollectionState,
    CgroupCollector,
    CgroupCounterTrack,
    CgroupLifetimeState,
    KIND_CGROUP_PROBE_PATH,
    cgroup_docker_exec_argv,
    cgroup_records_from_probe,
    fetch_cgroup_probe,
    is_valid_cgroup_container_id,
    parse_cgroup_probe_stdout,
    partition_cgroup_container_ids,
    process_identity_key,
)

CONTAINER_ID = "a" * 64
CONTAINER_ID_B = "b" * 64
NODE = "offscreen-release-control-plane"
NODE_ID = "c" * 64
WORKER_ID = "d" * 64
ENDPOINT = DockerEndpoint(host="unix:///run/docker.sock", daemon_id="daemon-a", socket_id=(0, 0, 0))
INVENTORY = KindInventory(
    daemon_id="daemon-a", nodes=(KindNode(NODE, NODE_ID), KindNode(WORKER, WORKER_ID))
)
RELEASE_CONFIG = RuntimeConfig(
    docker_context="default",
    kubeconfig_path="/tmp/kube.json",
    kube_context="kind-offscreen-release",
    installation_id="install",
)


def _release_docker(test: unittest.TestCase) -> FakeDocker:
    """The verified release daemon behind context `default`, matching INVENTORY."""
    docker = FakeDocker()
    test.addCleanup(docker.close)
    docker.add_daemon(
        "default", "daemon-a", [kind_node(NODE, NODE_ID), kind_node(WORKER, WORKER_ID)]
    )
    return docker


def _cgroup_cycle(
    collector: CgroupCollector,
    ids: list[str] = [CONTAINER_ID],
    state: CgroupCollectionState | None = None,
):
    return collector.collect_cycle(
        clock=InjectableClock(monotonic_ns=lambda: 1_000_000),
        collector_session=new_collector_session(),
        kind=INVENTORY,
        container_ids_by_node={NODE: list(ids)},
        state=state or CgroupCollectionState(),
        now_mono_s=100.0,
        kube_probes_permitted=True,
    )


def _run_probe(
    cgroup_root: Path,
    proc_root: Path,
    ids: list[str],
    *,
    extra_env: dict[str, str] | None = None,
) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env["CGROUP_ROOT"] = str(cgroup_root)
    env["PROC_ROOT"] = str(proc_root)
    if extra_env:
        env.update(extra_env)
    return subprocess.run(
        ["bash", str(CGROUP_PROBE_SCRIPT)],
        input="\n".join(ids) + ("\n" if ids else ""),
        capture_output=True,
        text=True,
        timeout=10,
        env=env,
        check=False,
    )


def _seed_cgroup_v2_root(root: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    (root / "cgroup.controllers").write_text("memory pids\n", encoding="utf-8")


def _seed_container_cgroup(
    root: Path,
    container_id: str,
    *,
    current: int = 100,
    peak: int = 500,
    oom_kill: int = 2,
    procs: list[int] | None = None,
) -> Path:
    cgroup_dir = root / "kubepods.slice" / f"cri-containerd-{container_id}.scope"
    cgroup_dir.mkdir(parents=True, exist_ok=True)
    (cgroup_dir / "memory.current").write_text(f"{current}\n", encoding="utf-8")
    (cgroup_dir / "memory.peak").write_text(f"{peak}\n", encoding="utf-8")
    (cgroup_dir / "memory.events").write_text(
        f"oom_kill {oom_kill}\nlow 0\n", encoding="utf-8"
    )
    (cgroup_dir / "cpu.stat").write_text("usage_usec 12345\n", encoding="utf-8")
    proc_lines = "\n".join(str(pid) for pid in (procs or [])) + ("\n" if procs else "")
    (cgroup_dir / "cgroup.procs").write_text(proc_lines, encoding="utf-8")
    return cgroup_dir


def _seed_proc(proc_root: Path, pid: int, *, starttime: int = 1000, comm: str = "node") -> None:
    proc_root.mkdir(parents=True, exist_ok=True)
    stat_line = (
        f"{pid} ({comm}) S 1 0 0 0 0 0 0 0 0 "
        f"10 20 0 0 0 0 0 0 {starttime} 0 512\n"
    )
    status = "Name:\tnode\nState:\tS (sleeping)\nVmRSS:\t1024 kB\nThreads:\t2\n"
    proc_dir = proc_root / str(pid)
    proc_dir.mkdir(parents=True, exist_ok=True)
    (proc_dir / "stat").write_text(stat_line, encoding="utf-8")
    (proc_dir / "status").write_text(status, encoding="utf-8")


class CgroupProbeScriptTest(unittest.TestCase):
    def test_peak_file_retained_when_current_drops(self) -> None:
        """REC-14."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "cgroup"
            proc = Path(tmp) / "proc"
            _seed_cgroup_v2_root(root)
            cg = _seed_container_cgroup(root, CONTAINER_ID, current=80, peak=900)
            completed = _run_probe(root, proc, [CONTAINER_ID])
            self.assertEqual(completed.returncode, 0)
            row = json.loads(completed.stdout.strip().splitlines()[0])
            self.assertEqual(row["memory"]["current"], 80)
            self.assertEqual(row["memory"]["peak"], 900)
            # Simulate gauge drop without rewriting kernel peak file.
            (cg / "memory.current").write_text("40\n", encoding="utf-8")
            self.assertEqual((cg / "memory.peak").read_text(encoding="utf-8").strip(), "900")

    def test_oom_kill_counter_visible(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "cgroup"
            proc = Path(tmp) / "proc"
            _seed_cgroup_v2_root(root)
            _seed_container_cgroup(root, CONTAINER_ID, oom_kill=3)
            completed = _run_probe(root, proc, [CONTAINER_ID])
            row = json.loads(completed.stdout.strip())
            self.assertEqual(row["memory"]["events"]["oom_kill"], 3)

    def test_process_start_ticks_identity(self) -> None:
        """REC-10."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "cgroup"
            proc = Path(tmp) / "proc"
            _seed_cgroup_v2_root(root)
            _seed_container_cgroup(root, CONTAINER_ID, procs=[42])
            _seed_proc(proc, 42, starttime=5555, comm="node")
            completed = _run_probe(root, proc, [CONTAINER_ID])
            row = json.loads(completed.stdout.strip())
            proc_row = row["processes"][0]
            self.assertEqual(proc_row["pid"], 42)
            self.assertEqual(proc_row["starttimeTicks"], 5555)

    def test_ambiguous_cgroup_refused(self) -> None:
        """REC-16."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "cgroup"
            proc = Path(tmp) / "proc"
            _seed_cgroup_v2_root(root)
            (root / "a" / f"cri-containerd-{CONTAINER_ID}.scope").mkdir(parents=True)
            (root / "b" / f"cri-containerd-{CONTAINER_ID}.scope").mkdir(parents=True)
            completed = _run_probe(root, proc, [CONTAINER_ID])
            row = json.loads(completed.stdout.strip())
            self.assertEqual(row["state"], "gap")
            self.assertIn("ambiguous", row["gapReason"])

    def test_malicious_input_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "cgroup"
            proc = Path(tmp) / "proc"
            _seed_cgroup_v2_root(root)
            completed = _run_probe(
                root,
                proc,
                ["$(rm -rf /)", "not-hex", "A" * 64, f"../{CONTAINER_ID}"],
            )
            lines = [json.loads(line) for line in completed.stdout.splitlines() if line.strip()]
            self.assertEqual(len(lines), 4)
            for row in lines:
                self.assertEqual(row["state"], "gap")

    def test_no_cgroup_mutation(self) -> None:
        """REC-44."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "cgroup"
            proc = Path(tmp) / "proc"
            _seed_cgroup_v2_root(root)
            cg = _seed_container_cgroup(root, CONTAINER_ID)
            before_peak = (cg / "memory.peak").read_text(encoding="utf-8")
            before_mtime = (cg / "memory.peak").stat().st_mtime_ns
            marker = cg / "probe_marker"
            marker.write_text("must-stay\n", encoding="utf-8")
            _run_probe(root, proc, [CONTAINER_ID])
            self.assertEqual((cg / "memory.peak").read_text(encoding="utf-8"), before_peak)
            self.assertEqual((cg / "memory.peak").stat().st_mtime_ns, before_mtime)
            self.assertEqual(marker.read_text(encoding="utf-8"), "must-stay\n")

    def test_probe_deadline_timeout_gap(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "cgroup"
            proc = Path(tmp) / "proc"
            _seed_cgroup_v2_root(root)
            _seed_container_cgroup(root, CONTAINER_ID, procs=list(range(1, 120)))
            for pid in range(1, 120):
                _seed_proc(proc, pid, starttime=pid)
            completed = _run_probe(
                root,
                proc,
                [CONTAINER_ID],
                extra_env={
                    "PROBE_DEADLINE_S": "0",
                    "PROBE_START_EPOCH": str(int(time.time()) - 10),
                    "MAX_PROCS": "100",
                },
            )
            row = json.loads(completed.stdout.strip())
            self.assertTrue(row.get("processTruncated") or row.get("state") == "gap")


class CgroupPythonTest(unittest.TestCase):
    def test_lifetime_peak_survives_gauge_drop(self) -> None:
        """REC-14."""
        state = CgroupLifetimeState()
        first = state.merge_memory({"current": 500, "peak": 800})
        self.assertEqual(first["lifetimePeakBytes"], 800)
        second = state.merge_memory({"current": 100, "peak": 150})
        self.assertEqual(second["lifetimePeakBytes"], 800)
        self.assertTrue(second["gaugeBelowLifetimePeak"])

    def test_oom_kill_delta_and_reset(self) -> None:
        """REC-15."""
        track = CgroupCounterTrack()
        delta, reset = track.observe(2)
        self.assertIsNone(delta)
        self.assertFalse(reset)
        delta, reset = track.observe(5)
        self.assertEqual(delta, 3)
        self.assertFalse(reset)
        delta, reset = track.observe(1)
        self.assertEqual(delta, 1)
        self.assertTrue(reset)

    def test_pid_reuse_distinct_identity(self) -> None:
        """REC-10."""
        first = process_identity_key(NODE, {"pid": 99, "starttimeTicks": 111})
        second = process_identity_key(NODE, {"pid": 99, "starttimeTicks": 222})
        self.assertNotEqual(first, second)

    def test_partition_rejects_invalid_ids(self) -> None:
        accepted, gaps = partition_cgroup_container_ids(
            [CONTAINER_ID, "evil;rm", CONTAINER_ID]
        )
        self.assertEqual(accepted, [CONTAINER_ID])
        self.assertEqual(len(gaps), 2)

    def test_docker_exec_argv_addresses_the_verified_node_id_only(self) -> None:
        """REC-43."""
        argv = cgroup_docker_exec_argv(ENDPOINT, KindNode(NODE, NODE_ID))
        self.assertEqual(
            argv, ["--host", ENDPOINT.host, "exec", "-i", NODE_ID, KIND_CGROUP_PROBE_PATH]
        )
        self.assertNotIn(NODE, argv)
        self.assertNotIn(CONTAINER_ID, " ".join(argv))

    def test_fetch_cgroup_probe_stdin_only_ids(self) -> None:
        captured: dict[str, str] = {}

        def fake_stdin(
            command: str,
            args: list[str],
            *,
            timeout_s: float,
            stdin_text: str,
        ) -> CommandOutcome:
            captured["stdin"] = stdin_text
            captured["args"] = " ".join(args)
            return CommandOutcome(
                ok=True,
                status=0,
                stdout=json.dumps({"containerId": CONTAINER_ID, "state": "ok", "memory": {}})
                + "\n",
                stderr="",
            )

        stdout, access, _ = fetch_cgroup_probe(
            ENDPOINT,
            KindNode(NODE, NODE_ID),
            [CONTAINER_ID],
            run_stdin=fake_stdin,
        )
        self.assertEqual(access.value, "ok")
        self.assertIn(CONTAINER_ID, captured["stdin"])
        self.assertNotIn(CONTAINER_ID, captured["args"])
        self.assertIsNotNone(stdout)

    @unittest.mock.patch("kube.refuse_cross_target", return_value=(True, ""))
    def test_collector_emits_cgroup_snapshot(self, _mock_refuse: object) -> None:
        probe_line = json.dumps(
            {
                "containerId": CONTAINER_ID,
                "state": "ok",
                "cgroupPath": f"/kubepods/cri-containerd-{CONTAINER_ID}.scope",
                "memory": {"current": 10, "peak": 50},
                "processes": [{"pid": 1, "starttimeTicks": 9, "state": "S"}],
                "processTruncated": False,
            }
        )

        def fake_stdin(
            command: str,
            args: list[str],
            *,
            timeout_s: float,
            stdin_text: str,
        ) -> CommandOutcome:
            return CommandOutcome(ok=True, status=0, stdout=probe_line + "\n", stderr="")

        collector = CgroupCollector(RELEASE_CONFIG, run=_release_docker(self), run_stdin=fake_stdin)
        records, access = _cgroup_cycle(collector)
        self.assertEqual(access.value, "gap")  # the worker has no pod containers in this fixture
        kinds = [row["kind"] for row in records]
        self.assertIn("cgroup_snapshot", kinds)

    def test_is_valid_cgroup_container_id(self) -> None:
        self.assertTrue(is_valid_cgroup_container_id(CONTAINER_ID))
        self.assertFalse(is_valid_cgroup_container_id("ABC"))
        self.assertFalse(is_valid_cgroup_container_id(CONTAINER_ID.upper()))


_VALID_PROBE_LINE = json.dumps(
    {
        "containerId": CONTAINER_ID,
        "state": "ok",
        "cgroupPath": f"/kubepods/cri-containerd-{CONTAINER_ID}.scope",
        "memory": {"current": 10, "peak": 50},
        "processes": [],
        "processTruncated": False,
    }
)


def _local_probe(code: str, *, max_output_bytes: int = 4 * 1024 * 1024):
    """A cgroup stdin runner that runs a local Python child through the real bounded runner."""

    def run_stdin(command: str, args: list[str], *, timeout_s: float, stdin_text: str):
        return run_bounded_command(
            [sys.executable, "-c", code],
            timeout_s=timeout_s,
            stdin_bytes=stdin_text.encode(),
            max_output_bytes=max_output_bytes,
        )

    return run_stdin


class CgroupIncompleteOutputTest(unittest.TestCase):
    """Valid NDJSON from a failed, timed-out or overflowing probe is never a sample."""

    @unittest.mock.patch("kube.refuse_cross_target", return_value=(True, ""))
    def _cycle(self, run_stdin, _mock_refuse: object):
        collector = CgroupCollector(RELEASE_CONFIG, run=_release_docker(self), run_stdin=run_stdin)
        return _cgroup_cycle(collector)

    def _assert_no_sample(self, run_stdin, access_state: str) -> None:
        records, access = self._cycle(run_stdin)
        self.assertNotIn("cgroup_snapshot", [record["kind"] for record in records])
        self.assertEqual(access.value, access_state)
        coverage = [record["coverage"] for record in records if record["kind"] == "coverage"]
        self.assertTrue(coverage)
        self.assertNotIn(CONTAINER_ID, json.dumps(coverage))  # no raw probe output persisted

    def test_complete_probe_output_is_a_sample(self) -> None:
        code = f"import sys; sys.stdin.read(); print({_VALID_PROBE_LINE!r})"
        records, access = self._cycle(_local_probe(code))
        self.assertEqual(access.value, "gap")  # the worker has no pod containers in this fixture
        self.assertIn("cgroup_snapshot", [record["kind"] for record in records])

    def test_nonzero_exit_with_valid_ndjson_is_not_a_sample(self) -> None:
        """REC-51."""
        code = f"import sys; sys.stdin.read(); print({_VALID_PROBE_LINE!r}); sys.exit(1)"
        self._assert_no_sample(_local_probe(code), "unreadable")

    def test_overflowing_output_with_valid_ndjson_is_not_a_sample(self) -> None:
        """REC-51."""
        code = f"import sys; sys.stdin.read(); print({_VALID_PROBE_LINE!r}); print('x' * 4096)"
        self._assert_no_sample(_local_probe(code, max_output_bytes=1024), "unreadable")

    def test_timed_out_probe_after_valid_ndjson_is_not_a_sample(self) -> None:
        """REC-51."""
        code = (
            f"import sys, time; sys.stdin.read(); print({_VALID_PROBE_LINE!r}, flush=True); "
            "time.sleep(60)"
        )
        with unittest.mock.patch("kube.CGROUP_PROBE_TIMEOUT_S", 0.5):
            self._assert_no_sample(_local_probe(code), "timeout")


@unittest.mock.patch("kube.refuse_cross_target", return_value=(True, ""))
class CgroupNodeIdentityTest(unittest.TestCase):
    """Proof 7: node ownership is re-established before exec, which names the verified ID."""

    def setUp(self) -> None:
        self.docker = _release_docker(self)
        self.collector = CgroupCollector(
            RELEASE_CONFIG, run=self.docker, run_stdin=self.docker.run_stdin
        )

    def _skipped_reason(self, records) -> str:
        (record,) = records
        self.assertEqual(record["coverage"]["cgroupAccessState"], "skipped")
        return record["coverage"]["reason"]

    def test_verified_node_is_probed_by_full_id(self, _refuse: object) -> None:
        """REC-43."""
        records, access = _cgroup_cycle(self.collector)
        self.assertEqual(access.value, "gap")  # the worker has no pod containers in this fixture
        self.assertIn("cgroup_snapshot", [record["kind"] for record in records])
        ((args, stdin_text),) = self.docker.exec_calls
        self.assertEqual(args[2:], ["exec", "-i", NODE_ID, KIND_CGROUP_PROBE_PATH])
        self.assertEqual(args[:2], ["--host", self.docker.contexts["default"]])
        self.assertEqual(stdin_text.split(), [CONTAINER_ID])

    def test_node_replaced_before_the_cycle_is_never_executed(self, _refuse: object) -> None:
        """REC-43."""
        host = self.docker.contexts["default"]
        self.docker.containers[host][0] = kind_node(NODE, "e" * 64)  # same name, new container
        records, access = _cgroup_cycle(self.collector)
        self.assertEqual(access.value, "skipped")
        self.assertEqual(
            self._skipped_reason(records), "kind node identity changed since verification"
        )
        self.assertEqual(self.docker.exec_calls, [])

    def test_node_replaced_after_admission_is_not_reached_by_name(self, _refuse: object) -> None:
        """REC-43."""
        host = self.docker.contexts["default"]
        replacement = kind_node(NODE, "e" * 64)

        def replace_then_exec(command, args, *, timeout_s, stdin_text):
            self.docker.containers[host][0] = replacement  # the race: after admission
            return self.docker.run_stdin(command, args, timeout_s=timeout_s, stdin_text=stdin_text)

        self.collector.run_stdin = replace_then_exec
        records, access = _cgroup_cycle(self.collector)
        ((args, _),) = self.docker.exec_calls
        self.assertEqual(args[4], NODE_ID)  # the verified ID, never the name
        self.assertNotIn(NODE, args)
        self.assertNotIn(replacement.container_id, args)
        self.assertEqual(access.value, "unreadable")  # the verified ID no longer exists
        self.assertNotIn("cgroup_snapshot", [record["kind"] for record in records])

    def test_changed_daemon_identity_refuses_exec(self, _refuse: object) -> None:
        """REC-43."""
        other = self.docker.local_socket("other")
        self.docker.daemon_ids[other] = "daemon-b"
        self.docker.containers[other] = [kind_node(NODE, NODE_ID), kind_node(WORKER, WORKER_ID)]
        self.docker.contexts["default"] = other
        records, access = _cgroup_cycle(self.collector)
        self.assertEqual(
            self._skipped_reason(records), "docker daemon identity changed since kind verification"
        )
        self.assertEqual(self.docker.exec_calls, [])

    def test_unresolvable_endpoint_refuses_exec(self, _refuse: object) -> None:
        """REC-43."""
        self.docker.contexts["default"] = "ssh://user@remote"
        records, _ = _cgroup_cycle(self.collector)
        self.assertEqual(
            self._skipped_reason(records), "docker context endpoint is not a local unix socket"
        )
        self.assertEqual(self.docker.exec_calls, [])
        self.assertEqual(self.docker.daemon_calls(), [])


    def _swap_during_exec(self, swap) -> CgroupCollectionState:
        """Run one cycle in which `swap` changes the daemon while the probe executes."""

        def swap_then_exec(command, args, *, timeout_s, stdin_text):
            outcome = self.docker.run_stdin(
                command, args, timeout_s=timeout_s, stdin_text=stdin_text
            )
            swap()
            return outcome

        self.collector.run_stdin = swap_then_exec
        state = CgroupCollectionState()
        records, access = _cgroup_cycle(self.collector, state=state)
        self.assertEqual(len(self.docker.exec_calls), 1)  # the probe ran and answered
        self.assertEqual(access.value, "skipped")
        self.assertNotIn("cgroup_snapshot", [record["kind"] for record in records])
        self.assertEqual(state, CgroupCollectionState())  # schedule and lifetimes untouched
        self.reason = self._skipped_reason(records)
        return state

    def test_daemon_replaced_behind_the_socket_during_exec_discards_the_probe(
        self, _refuse: object
    ) -> None:
        """REC-41."""
        host = self.docker.contexts["default"]
        self._swap_during_exec(lambda: self.docker.daemon_ids.__setitem__(host, "daemon-b"))
        self.assertEqual(self.reason, "docker daemon identity changed during cycle")

    def test_socket_replaced_during_exec_discards_the_probe(self, _refuse: object) -> None:
        """REC-41."""
        host = self.docker.contexts["default"]
        self._swap_during_exec(lambda: self.docker.replace_socket(host))
        self.assertEqual(self.reason, "docker socket replaced during cycle")

    def test_daemon_replaced_after_the_inventory_read_refuses_exec(self, _refuse: object) -> None:
        """REC-41, REC-43."""
        host = self.docker.contexts["default"]

        def swap_after_inventory(args: list[str]) -> None:
            if args[2:3] == ["inspect"]:
                self.docker.daemon_ids[host] = "daemon-b"

        self.docker.before = swap_after_inventory
        records, _ = _cgroup_cycle(self.collector)
        self.assertEqual(
            self._skipped_reason(records), "docker daemon identity changed during cycle"
        )
        self.assertEqual(self.docker.exec_calls, [])

    def test_stable_daemon_checks_the_same_endpoint_before_and_after_exec(
        self, _refuse: object
    ) -> None:
        host = self.docker.contexts["default"]
        _cgroup_cycle(self.collector)
        resolved = [args for args in self.docker.calls if args[:2] == ["context", "inspect"]]
        self.assertEqual(len(resolved), 1)  # the context is resolved once per cycle
        verbs = [args[2] for args in self.docker.calls if args[:2] == ["--host", host]]
        self.assertEqual(verbs, ["info", "ps", "inspect", "info", "exec", "info"])


class ParseProbeTest(unittest.TestCase):
    def test_parse_malformed_line_gap(self) -> None:
        rows = parse_cgroup_probe_stdout('{"ok":true}\nnot-json\n')
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1]["state"], "gap")


if __name__ == "__main__":
    unittest.main()