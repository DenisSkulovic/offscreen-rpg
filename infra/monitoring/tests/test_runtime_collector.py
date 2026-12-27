#!/usr/bin/env python3
"""Fixture tests for collector runtime wiring (INF49 T03)."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
import unittest.mock
from pathlib import Path
from typing import Any

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from collector import CollectorConfig, MonitoringCollector, build_collector_from_config  # noqa: E402
from docker_fixtures import FakeContainer, FakeDocker  # noqa: E402
from host import build_meminfo_text  # noqa: E402
from processes import FakeProcRoot  # noqa: E402
import runtime  # noqa: E402
from records import FAST_TICK_NS, InjectableClock, build_scope_id  # noqa: E402
from runtime import (  # noqa: E402
    KindInventory,
    KindNode,
    RELEASE_API_PORT,
    RELEASE_KUBE_CONTEXT,
    CommandCleanupError,
    CommandOutcome,
)
from storage import PRIVATE_DIR_MODE, read_all_complete_records  # noqa: E402

FAST_TICK_S = FAST_TICK_NS / 1_000_000_000
INSTALLATION_ID = "install-runtime-collector"
BOOT_ID = "boot-runtime-collector"
CONTAINER_ID = "a" * 64  # Docker container (a Kind node) seen by `docker ps`
POD_CONTAINER_ID = "b" * 64  # CRI container of the release pod
CONTROL_PLANE = "offscreen-release-control-plane"
WORKER = "offscreen-release-worker"
CONTROL_PLANE_ID = "c" * 64  # the release node containers' immutable identities
WORKER_ID = "d" * 64
DAEMON_ID = "daemon-fixture"


def _pod_item(node_name: str, *, context_marker: str) -> dict[str, Any]:
    return {
        "metadata": {
            "uid": f"pod-{context_marker}",
            "namespace": "default",
        },
        "status": {
            "nodeName": node_name,
            "containerStatuses": [
                {
                    "name": "app",
                    "containerID": f"cri-containerd://{POD_CONTAINER_ID}",
                    "restartCount": 0,
                    "state": {"running": {"startedAt": "2026-01-01T00:00:00Z"}},
                }
            ],
        },
        "spec": {"containers": [{"name": "app"}]},
    }


class RecordingRunner:
    def __init__(self, responses: dict[tuple[str, tuple[str, ...]], CommandOutcome]) -> None:
        self.responses = responses
        self.calls: list[tuple[str, list[str], float]] = []

    def __call__(
        self,
        command: str,
        args: list[str],
        *,
        timeout_s: float = 2.5,
    ) -> CommandOutcome:
        self.calls.append((command, list(args), timeout_s))
        key = (command, tuple(args))
        if key in self.responses:
            return self.responses[key]
        for (cmd, pattern), outcome in self.responses.items():
            if cmd != command:
                continue
            if len(pattern) <= len(args) and args[: len(pattern)] == list(pattern):
                return outcome
        return CommandOutcome(ok=False, status=1, stdout="", stderr="unmocked")

    def kubectl_verbs(self) -> list[str]:
        """The kubectl operation of each call: `config` or `get` (after the pinned flags)."""
        verbs = []
        for command, args, _ in self.calls:
            if command != "kubectl":
                continue
            rest = args[4:]
            if rest[:2] == ["--request-timeout", "3s"]:
                rest = rest[2:]
            verbs.append(rest[0])
        return verbs


class MissingCommandRunner(RecordingRunner):
    """No docker, kind or kubectl on PATH."""

    def __init__(self) -> None:
        super().__init__({})

    def __call__(self, command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
        self.calls.append((command, list(args), timeout_s))
        return CommandOutcome(ok=False, status=None, stdout="", stderr="", missing=True)


class UnconfirmedCleanupRunner(RecordingRunner):
    """Every command is refused: an earlier command could not be confirmed terminated."""

    def __init__(self) -> None:
        super().__init__({})

    def __call__(self, command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
        self.calls.append((command, list(args), timeout_s))
        raise CommandCleanupError("previous runtime command not confirmed terminated")


def _stat_line(pid: int, comm: str, *, starttime: int = 42_000, rss: int = 512) -> bytes:
    tail = f"S 1 0 0 0 0 0 0 0 0 100 50 0 0 0 0 0 0 {starttime} 0 {rss}"
    return f"{pid} ({comm}) {tail}\n".encode("utf-8")


def _proc_bundle(pid: int, comm: str) -> dict[str, bytes]:
    return {
        "stat": _stat_line(pid, comm),
        "status": f"VmRSS:\t1000 kB\nVmHWM:\t1000 kB\nThreads:\t1\n".encode(),
        "io": b"read_bytes:\t1\nwrite_bytes:\t2\n",
        "cgroup": b"0::/user.slice\n",
        "cmdline": b"node\x00",
        "exe": b"/usr/bin/node\n",
        "smaps_rollup": b"Pss:\t64 kB\n",
    }


def _kubeconfig_view(context: str, cluster: str, port: int) -> str:
    return json.dumps(
        {
            "current-context": context,
            "contexts": [
                {
                    "name": context,
                    "context": {
                        "cluster": cluster,
                        "user": f"kind-{cluster}",
                        "name": context,
                    },
                }
            ],
            "clusters": [
                {
                    "name": cluster,
                    "cluster": {"server": f"https://127.0.0.1:{port}"},
                }
            ],
        }
    )


def _bootstrap_runner(kube_path: Path) -> RecordingRunner:
    """The release cluster's kubectl answers; Docker is the FakeDocker in front of it."""
    return RecordingRunner(
        {}
        | {
            (
                "kubectl",
                (
                    "--kubeconfig",
                    str(kube_path.resolve()),
                    "--context",
                    context,
                    "config",
                    "view",
                    "--minify",
                    "-o",
                    "json",
                ),
            ): CommandOutcome(
                ok=True,
                status=0,
                stdout=_kubeconfig_view(
                    context,
                    "kind-offscreen-release",
                    RELEASE_API_PORT,
                ),
                stderr="",
            )
            for context in ("kind-offscreen-release",)
        }
        | {
            (
                "kubectl",
                (
                    "--kubeconfig",
                    str(kube_path.resolve()),
                    "--context",
                    context,
                    "--request-timeout",
                    "3s",
                    "get",
                    "--raw",
                    path,
                ),
            ): CommandOutcome(
                ok=True,
                status=0,
                stdout=json.dumps(
                    {
                        "pods": [],
                        "node": {
                            "nodeName": node,
                            "memory": {
                                "time": "2026-01-01T00:00:00Z",
                                "usageBytes": 100,
                                "workingSetBytes": 80,
                            },
                        },
                    }
                ),
                stderr="",
            )
            for context, node in (
                ("kind-offscreen-release", "offscreen-release-control-plane"),
                ("kind-offscreen-release", "offscreen-release-worker"),
            )
            for path in (
                f"/api/v1/nodes/{node}/proxy/stats/summary",
            )
        }
        | {
            (
                "kubectl",
                (
                    "--kubeconfig",
                    str(kube_path.resolve()),
                    "--context",
                    context,
                    "--request-timeout",
                    "3s",
                    "get",
                    "pods",
                    "-A",
                    "-o",
                    "json",
                ),
            ): CommandOutcome(
                ok=True,
                status=0,
                stdout=json.dumps(
                    {
                        "items": [
                            _pod_item(
                                "offscreen-release-control-plane",
                                context_marker="release",
                            )
                        ]
                    }
                ),
                stderr="",
            )
            for context in ("kind-offscreen-release",)
        }
        | {
            (
                "kubectl",
                (
                    "--kubeconfig",
                    str(kube_path.resolve()),
                    "--context",
                    context,
                    "--request-timeout",
                    "3s",
                    "get",
                    "events",
                    "-A",
                    "-o",
                    "json",
                ),
            ): CommandOutcome(
                ok=True,
                status=0,
                stdout=json.dumps(
                    {
                        "items": [
                            {
                                "metadata": {"uid": "event-1", "resourceVersion": "7"},
                                "involvedObject": {"uid": "pod-release"},
                                "type": "Normal",
                                "reason": "Started",
                                "lastTimestamp": "2026-01-01T00:00:00Z",
                                "message": "free-form text is never persisted",
                            }
                        ],
                        "metadata": {"resourceVersion": "7"},
                    }
                ),
                stderr="",
            )
            for context in ("kind-offscreen-release",)
        }
    )


def _records(state_root: Path, stream: str) -> list[dict[str, Any]]:
    return [
        record
        for path in state_root.glob(f"{stream}-*.jsonl")
        for record in read_all_complete_records(path)
    ]


def _host_windows(state_root: Path) -> list[dict[str, Any]]:
    return [
        record
        for record in _records(state_root, "fast-raw")
        if record.get("source") == "host-fast-meminfo"
    ]


class RuntimeCollectorFixtureTest(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.mkdtemp(prefix="offscreen-runtime-collector-")
        self.state_root = Path(self._tmpdir)
        self.state_root.chmod(PRIVATE_DIR_MODE)
        self.kube_path = self.state_root / "kubeconfig.json"
        self.kube_path.write_text("{}", encoding="utf-8")
        self.kube = _bootstrap_runner(self.kube_path)
        self.docker = FakeDocker(other=self.kube)
        self.addCleanup(self.docker.close)
        self.host = self.docker.add_release_daemon(
            "fixture", DAEMON_ID, FakeContainer(CONTAINER_ID, "app")
        )

    def _build(
        self,
        *,
        config: CollectorConfig | None = None,
        runner: Any = None,
        mem_kib: int = 8_000_000,
        mono_step_s: float = FAST_TICK_S,
    ) -> tuple[MonitoringCollector, _FakeClock]:
        fake_clock = _FakeClock()
        config = config or CollectorConfig(
            installation_id=INSTALLATION_ID,
            state_root=str(self.state_root),
            docker_context="fixture",
            kubeconfig_path=str(self.kube_path),
        )
        runner = runner if runner is not None else self.docker
        collector = MonitoringCollector(
            config,
            clock=fake_clock.clock(),
            proc=FakeProcRoot({1000: _proc_bundle(1000, "node")}),
            store=__import__("storage").RecordStore(
                str(self.state_root),
                build_scope_id(INSTALLATION_ID, fake_clock.boot_id),
                fake_clock.clock(),
                create_root=True,
            ),
            read_meminfo=lambda: build_meminfo_text({"MemAvailable": mem_kib}),
            read_self_status=lambda: "VmRSS:\t2048 kB\n",
            read_boot_text=lambda: f"{BOOT_ID}\n",
            sleep=lambda _: fake_clock.advance(mono_step_s),
            mono=lambda: fake_clock._mono_ns / 1e9,
            collector_pid=4242,
            runtime_command_runner=runner,
            runtime_cgroup_runner=self.docker.run_stdin,
        )
        return collector, fake_clock

    def _run(self, max_ticks: int = 800, **kwargs: Any) -> MonitoringCollector:
        collector, _ = self._build(**kwargs)
        collector.run_until(max_ticks=max_ticks)
        return collector

    def _health(self) -> dict[str, Any]:
        health = [
            record
            for record in _records(self.state_root, "health")
            if record.get("source") == "collector.status"
        ]
        self.assertTrue(health)
        return health[-1]["collector"]

    def test_disabled_or_unconfigured_runtime_runs_no_commands(self) -> None:
        configs = {
            "disabled": CollectorConfig(
                installation_id=INSTALLATION_ID,
                state_root=str(self.state_root),
                enable_runtime_extension=False,
                docker_context="fixture",
                kubeconfig_path=str(self.kube_path),
            ),
            "no docker context": CollectorConfig(
                installation_id=INSTALLATION_ID,
                state_root=str(self.state_root),
                docker_context="",
                kubeconfig_path=str(self.kube_path),
            ),
            "no kubeconfig": CollectorConfig(
                installation_id=INSTALLATION_ID,
                state_root=str(self.state_root),
                docker_context="fixture",
                kubeconfig_path="  ",
            ),
        }
        for label, config in configs.items():
            with self.subTest(label):
                self.setUp()
                runner = _bootstrap_runner(self.kube_path)
                self._run(config=config, runner=runner, max_ticks=400)
                self.assertEqual(runner.calls, [])
                self.assertEqual(self.docker.exec_calls, [])
                self.assertEqual(_records(self.state_root, "runtime"), [])
                self.assertGreater(len(_host_windows(self.state_root)), 2)
                health = self._health()
                self.assertEqual(health["runtimeExtension"], "unsupported")
                self.assertEqual(health["runtimeProfiles"], 0)

    def test_release_runtime_is_one_state_with_one_boot_identity(self) -> None:
        collector, _ = self._build()
        runtime = collector._runtime
        assert runtime is not None
        self.assertEqual(runtime.config.kube_context, RELEASE_KUBE_CONTEXT)
        self.assertEqual(runtime.config.boot_id, BOOT_ID)
        self.assertEqual(collector.state.boot_id, BOOT_ID)
        for sampler in (runtime.docker, runtime.kube, runtime.cgroup):
            self.assertIs(sampler.config, runtime.config)
        self.assertTrue(runtime.kube_probes_permitted)
        self.assertEqual(
            runtime.kind,
            KindInventory(
                DAEMON_ID, (KindNode(CONTROL_PLANE, CONTROL_PLANE_ID), KindNode(WORKER, WORKER_ID))
            ),
        )

        collector.run_until(max_ticks=800)
        self.assertIs(collector._runtime, runtime)
        expected_scopes = {
            build_scope_id(INSTALLATION_ID, BOOT_ID, boundary)
            for boundary in (
                f"docker:fixture:{DAEMON_ID}",
                f"kube:{RELEASE_KUBE_CONTEXT}",
                f"cgroup:{RELEASE_KUBE_CONTEXT}",
            )
        }
        runtime_scopes = {record["scopeId"] for record in _records(self.state_root, "runtime")}
        self.assertEqual(runtime_scopes, expected_scopes)
        heartbeat_boots = {
            record["coverage"]["bootId"]
            for record in _records(self.state_root, "events")
            if record.get("source") == "collector.heartbeat"
        }
        self.assertEqual(heartbeat_boots, {BOOT_ID})
        health = self._health()
        self.assertEqual(health["runtimeExtension"], "supported")
        self.assertEqual(health["runtimeProfiles"], 1)

    def test_release_runtime_records_real_samples(self) -> None:
        """REC-6."""
        self._run(max_ticks=800)
        records = _records(self.state_root, "runtime")

        docker = [
            r
            for r in records
            if r["kind"] == "docker_snapshot" and r["docker"]["containerId"] == CONTAINER_ID
        ]
        self.assertTrue(docker)
        self.assertEqual(docker[0]["stats"]["memUsageUsedBytes"], 10 * 1024 * 1024)
        self.assertFalse(docker[0]["target"]["kubeProbesSkipped"])

        kubelet = [r for r in records if r.get("source") == "runtime.kubelet"]
        self.assertEqual({r["target"]["nodeName"] for r in kubelet}, {CONTROL_PLANE, WORKER})
        self.assertEqual(kubelet[0]["kubelet"]["memory"]["workingSetBytes"], 80)

        pods = [r for r in records if r.get("source") == "runtime.kube.pods"]
        self.assertTrue(pods)
        self.assertEqual(pods[0]["pod"]["podUid"], "pod-release")

        events = [r for r in records if r.get("source") == "runtime.kube.events"]
        self.assertEqual(len(events), 1)  # deduplicated across cycles
        self.assertEqual(events[0]["event"]["reason"], "Started")
        self.assertNotIn("free-form", json.dumps(events[0]))

        cgroups = [r for r in records if r["kind"] == "cgroup_snapshot"]
        self.assertTrue(cgroups)
        self.assertEqual(
            cgroups[0]["target"], {"nodeName": CONTROL_PLANE, "containerId": POD_CONTAINER_ID}
        )
        self.assertEqual(cgroups[0]["cgroup"]["memory"]["peak"], 50)
        self.assertTrue(self.docker.exec_calls)
        for args, stdin_text in self.docker.exec_calls:
            self.assertEqual(args[:5], ["--host", self.host, "exec", "-i", CONTROL_PLANE_ID])
            self.assertNotIn(POD_CONTAINER_ID, " ".join(args))
            self.assertEqual(stdin_text.split(), [POD_CONTAINER_ID])

    def test_invalid_kube_identity_refuses_kube_and_cgroup_probes(self) -> None:
        """REC-42."""
        # Release context pointing at a non-release loopback port.
        self.kube.responses[
            (
                "kubectl",
                (
                    "--kubeconfig",
                    str(self.kube_path.resolve()),
                    "--context",
                    RELEASE_KUBE_CONTEXT,
                    "config",
                    "view",
                    "--minify",
                    "-o",
                    "json",
                ),
            )
        ] = CommandOutcome(
            ok=True,
            status=0,
            stdout=_kubeconfig_view(
                RELEASE_KUBE_CONTEXT, RELEASE_KUBE_CONTEXT, RELEASE_API_PORT + 1
            ),
            stderr="",
        )
        collector = self._run(max_ticks=400)
        self.assertFalse(collector._runtime.kube_probes_permitted)
        self.assertEqual(self.kube.kubectl_verbs(), ["config"])  # the startup identity check only
        self.assertEqual(self.docker.exec_calls, [])
        runtime_records = _records(self.state_root, "runtime")
        coverage = [r["coverage"] for r in runtime_records if r["kind"] == "coverage"]
        self.assertIn("refused", {c.get("kubeAccessState") for c in coverage})
        self.assertIn("skipped", {c.get("cgroupAccessState") for c in coverage})
        sampled = {"pod_snapshot", "cgroup_snapshot"}
        self.assertFalse([r for r in runtime_records if r["kind"] in sampled])
        self.assertGreater(len(_host_windows(self.state_root)), 2)

    def test_missing_commands_keep_host_collection(self) -> None:
        """REC-62."""
        runner = MissingCommandRunner()
        collector = self._run(runner=runner, max_ticks=400)
        self.assertFalse(collector._runtime.kube_probes_permitted)
        self.assertEqual(runner.kubectl_verbs(), ["config"])
        self.assertEqual(self.docker.exec_calls, [])
        docker_coverage = [
            r["coverage"]
            for r in _records(self.state_root, "runtime")
            if r["kind"] == "coverage" and r["source"] == "runtime.docker"
        ]
        self.assertTrue(docker_coverage)
        self.assertEqual({c["dockerAccessState"] for c in docker_coverage}, {"daemon_absent"})
        self.assertGreater(len(_host_windows(self.state_root)), 2)

    def test_refused_daemon_identity_keeps_host_collection(self) -> None:
        """REC-62: Proof 10: an unverifiable daemon refuses Docker, Kind and cgroup evidence only."""
        self.docker.overrides[("--host", self.host, "info")] = CommandOutcome(
            ok=True, status=0, stdout='""\n', stderr=""
        )
        collector = self._run(max_ticks=400)
        self.assertFalse(collector._runtime.kube_probes_permitted)
        self.assertEqual(
            {args[2] for args in self.docker.daemon_calls()}, {"info"}
        )  # no ps, inspect, stats or exec on an unverified daemon
        records = _records(self.state_root, "runtime")
        self.assertFalse([r for r in records if r["kind"] in {"docker_snapshot", "cgroup_snapshot"}])
        docker_coverage = [
            r["coverage"] for r in records if r["kind"] == "coverage" and r["source"] == "runtime.docker"
        ]
        self.assertTrue(docker_coverage)
        self.assertEqual({c["reason"] for c in docker_coverage}, {"docker daemon identity invalid"})
        self.assertGreater(len(_host_windows(self.state_root)), 2)

    def test_endpoint_path_with_embedded_nul_is_unreadable_coverage(self) -> None:
        """REC-38: H01: an unrepresentable socket path is refused before any filesystem or daemon call."""
        nul_path = json.dumps(self.host + "\0.sock")
        self.docker.overrides[("context", "inspect")] = CommandOutcome(
            ok=True, status=0, stdout=nul_path + "\n", stderr=""
        )
        with unittest.mock.patch("runtime.os.stat", wraps=os.stat) as stat_calls:
            collector = self._run(max_ticks=400)
        self.assertFalse([c for c in stat_calls.call_args_list if "\0" in str(c.args[0])])
        self.assertFalse(collector._runtime.kube_probes_permitted)
        self.assertEqual(self.docker.daemon_calls(), [])
        self.assertEqual(self.docker.exec_calls, [])
        records = _records(self.state_root, "runtime")
        self.assertFalse([r for r in records if r["kind"] in {"docker_snapshot", "cgroup_snapshot"}])
        docker_coverage = [
            r["coverage"] for r in records if r["kind"] == "coverage" and r["source"] == "runtime.docker"
        ]
        self.assertTrue(docker_coverage)
        self.assertEqual(
            {(c["dockerAccessState"], c["reason"]) for c in docker_coverage},
            {("unreadable", "docker context endpoint is not a local unix socket")},
        )
        self.assertNotIn("\\u0000", json.dumps(records))  # the raw endpoint is not persisted
        self.assertEqual(self._health()["workerGaps"], [])  # no worker crashed
        self.assertGreater(len(_host_windows(self.state_root)), 2)

    def test_unconfirmed_command_cleanup_is_disclosed_and_host_continues(self) -> None:
        """REC-62."""
        collector = self._run(runner=UnconfirmedCleanupRunner(), max_ticks=400)
        self.assertFalse(collector._runtime.kube_probes_permitted)
        self.assertEqual(self.docker.exec_calls, [])
        gaps = [
            record["coverage"]
            for record in _records(self.state_root, "events")
            if record.get("source") == "collector.worker"
        ]
        self.assertTrue(gaps)
        self.assertEqual(
            {(gap["worker"], gap["errorCode"]) for gap in gaps}, {("runtime-docker", "runtime")}
        )
        self.assertIn("runtime-docker:runtime", self._health()["workerGaps"])
        self.assertGreater(len(_host_windows(self.state_root)), 2)

    def test_contained_command_setup_failure_keeps_host_collection(self) -> None:
        """REC-62: Local commands whose runner setup fails after spawn: failed evidence, no crash."""
        spawned: list[int] = []

        def local_runner(
            command: str, args: list[str], *, timeout_s: float = 2.5
        ) -> CommandOutcome:
            outcome = runtime.run_bounded_command(
                [sys.executable, "-c", "import time; time.sleep(60)"], timeout_s=timeout_s
            )
            spawned.append(1)
            return outcome

        def failing_selector() -> None:
            raise OSError("selector setup failed")

        with unittest.mock.patch.object(runtime.selectors, "DefaultSelector", failing_selector):
            collector = self._run(runner=local_runner, max_ticks=400)
        self.assertTrue(spawned)
        self.assertFalse(collector._runtime.kube_probes_permitted)
        self.assertIsNone(runtime._unconfirmed_command)
        docker_coverage = [
            r["coverage"]
            for r in _records(self.state_root, "runtime")
            if r["kind"] == "coverage" and r["source"] == "runtime.docker"
        ]
        self.assertEqual({c["dockerAccessState"] for c in docker_coverage}, {"unreadable"})
        events = _records(self.state_root, "events")
        self.assertFalse([r for r in events if r.get("source") == "collector.worker"])
        self.assertGreater(len(_host_windows(self.state_root)), 2)

    def test_low_memory_suspends_runtime_cgroup(self) -> None:
        """REC-35."""
        self._run(mem_kib=500_000, max_ticks=1200)
        suspended = [
            record
            for record in _records(self.state_root, "events")
            if record.get("coverage", {}).get("runtimeCgroupSuspended")
        ]
        self.assertTrue(suspended)
        self.assertEqual(self.docker.exec_calls, [])
        runtime_kinds = {r["kind"] for r in _records(self.state_root, "runtime")}
        self.assertNotIn("cgroup_snapshot", runtime_kinds)

    def test_slow_runtime_does_not_stall_fast_sampler(self) -> None:
        collector, fake_clock = self._build()

        def slow_docker() -> None:
            fake_clock.advance(2.0)
            collector._run_runtime_docker()

        for worker in collector._workers:
            if worker.name == "runtime-docker":
                worker.callback = slow_docker  # type: ignore[method-assign]
        collector.run_until(max_ticks=400)
        self.assertGreater(len(_host_windows(self.state_root)), 2)


class CapturedBootIdentityTest(unittest.TestCase):
    """Proof 9 (MON-RUN-01 L01): one captured boot identity scopes every record."""

    def _run(self, read_boot_text) -> Path:
        state_root = Path(tempfile.mkdtemp(prefix="offscreen-boot-identity-"))
        self.addCleanup(__import__("shutil").rmtree, state_root, True)
        state_root.chmod(PRIVATE_DIR_MODE)
        fake_clock = _FakeClock()
        collector = build_collector_from_config(
            CollectorConfig(installation_id=INSTALLATION_ID, state_root=str(state_root)),
            clock=fake_clock.clock(),
            proc=FakeProcRoot({1000: _proc_bundle(1000, "node")}),
            read_meminfo=lambda: build_meminfo_text({"MemAvailable": 8_000_000}),
            read_self_status=lambda: "VmRSS:\t2048 kB\n",
            read_boot_text=read_boot_text,
            fixture=True,
        )
        collector._sleep = lambda _: fake_clock.advance(FAST_TICK_S)
        collector._mono = lambda: fake_clock._mono_ns / 1e9
        for worker in collector._workers:  # scheduled on the real clock at construction
            worker.schedule_start(collector._mono())
        collector.run_until(max_ticks=400)
        return state_root

    def _boots(self, state_root: Path) -> dict[str, set[str]]:
        boots: dict[str, set[str]] = {}
        for stream in ("fast-raw", "process", "health", "events"):
            for record in _records(state_root, stream):
                boots.setdefault(stream, set()).add(record["scopeId"].split(":")[1])
        return boots

    def test_injected_clock_cannot_carry_a_second_boot_identity(self) -> None:
        with self.assertRaises(TypeError):
            InjectableClock(boot_id="boot-conflicting")  # type: ignore[call-arg]
        boots = self._boots(self._run(lambda: "boot-captured\n"))
        self.assertEqual(set(boots), {"fast-raw", "process", "health", "events"})
        self.assertEqual(set().union(*boots.values()), {"boot-captured"})

    def test_unreadable_kernel_boot_identity_stays_unknown(self) -> None:
        def unreadable() -> str:
            raise OSError("boot_id unreadable")

        boots = self._boots(self._run(unreadable))
        self.assertEqual(set().union(*boots.values()), {"unknown-boot"})


class _FakeClock:
    def __init__(self) -> None:
        self._mono_ns = 0
        self.boot_id = BOOT_ID

    def advance(self, seconds: float) -> None:
        self._mono_ns += int(seconds * 1_000_000_000)

    def clock(self) -> InjectableClock:
        return InjectableClock(
            wall_seconds=lambda: 1_764_000_000.0 + self._mono_ns / 1e9,
            monotonic_ns=lambda: self._mono_ns,
        )


if __name__ == "__main__":
    unittest.main()