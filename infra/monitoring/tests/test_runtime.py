#!/usr/bin/env python3
"""Unit tests for explicit local runtime discovery and docker snapshots (INF45 T01)."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
import unittest.mock
from pathlib import Path

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))

from records import InjectableClock, encode_record, new_collector_session  # noqa: E402
import runtime  # noqa: E402
from runtime import (  # noqa: E402
    ALLOWED_KUBE_CONTEXTS,
    CommandCleanupError,
    run_bounded_command,
    DockerAccessState,
    DockerSnapshotCollector,
    KubeProbeState,
    RELEASE_API_PORT,
    RuntimeConfig,
    CommandOutcome,
    count_kubectl_probes,
    discover_kind_inventory,
    parse_byte_quantity,
    parse_docker_mem_usage_pair,
    parse_docker_stats_json,
    verify_kubeconfig_identity,
    verify_local_runtime,
    FORBIDDEN_PERSISTENCE_KEYS,
)

INSTALLATION_ID = "install-runtime-test"
FULL_ID_A = "a" * 64
FULL_ID_B = "b" * 64
SHORT_A = FULL_ID_A[:12]
SHORT_B = FULL_ID_B[:12]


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


def _kubeconfig_view(context: str, cluster: str, port: int) -> str:
    return json.dumps(
        {
            "current-context": context,
            "contexts": [
                {
                    "name": context,
                    "context": {"cluster": cluster, "user": f"kind-{cluster}", "name": context},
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


def _release_config(kube_path: Path, *, context: str = "kind-offscreen-release") -> RuntimeConfig:
    return RuntimeConfig(
        docker_context="default",
        kubeconfig_path=str(kube_path),
        kube_context=context,
        installation_id=INSTALLATION_ID,
        boot_id="boot-runtime",
    )


def _kind_bootstrap_runner(
    kube_path: Path,
    *,
    port: int = RELEASE_API_PORT,
    context: str = "kind-offscreen-release",
    cluster_name: str = "offscreen-release",
    docker_label: str = "offscreen-release",
) -> RecordingRunner:
    kube_cluster = f"kind-{cluster_name}"
    nodes = f"{cluster_name}-control-plane\n{cluster_name}-worker\n"
    return RecordingRunner(
        {
            ("kind", ("get", "clusters")): CommandOutcome(
                ok=True, status=0, stdout=f"{cluster_name}\n", stderr=""
            ),
            ("kind", ("get", "nodes", "--name", cluster_name)): CommandOutcome(
                ok=True, status=0, stdout=nodes, stderr=""
            ),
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
                stdout=_kubeconfig_view(context, kube_cluster, port),
                stderr="",
            ),
        }
    )


class ParseUnitsTest(unittest.TestCase):
    def test_iec_kib_mib_gib(self) -> None:
        self.assertEqual(parse_byte_quantity("512 KiB"), 512 * 1024)
        self.assertEqual(parse_byte_quantity("1.5 MiB"), int(1.5 * 1024 * 1024))
        self.assertEqual(parse_byte_quantity("2 GiB"), 2 * 1024**3)

    def test_si_kb_mb(self) -> None:
        self.assertEqual(parse_byte_quantity("100 kB"), 100_000)
        self.assertEqual(parse_byte_quantity("1 MB"), 1_000_000)

    def test_mem_usage_pair(self) -> None:
        used, limit = parse_docker_mem_usage_pair("100 MiB / 1 GiB")
        self.assertEqual(used, 100 * 1024 * 1024)
        self.assertEqual(limit, 1024 * 1024 * 1024)

    def test_cache_subtracted_working_set(self) -> None:
        metrics = parse_docker_stats_json(
            {"MemUsage": "300 MiB / 1 GiB", "Cache": "50 MiB", "PIDs": "3"}
        )
        self.assertEqual(metrics["memUsageUsedBytes"], 300 * 1024 * 1024)
        self.assertEqual(metrics["memCacheBytes"], 50 * 1024 * 1024)
        self.assertEqual(metrics["memWorkingSetBytes"], 250 * 1024 * 1024)


class VerifyKubeconfigTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(__file__).resolve().parent / "_fixture_kubeconfig_release.json"
        self.tmp.write_text("{}", encoding="utf-8")

    def tearDown(self) -> None:
        if self.tmp.exists():
            self.tmp.unlink()

    def test_exact_context_and_release_port(self) -> None:
        runner = _kind_bootstrap_runner(self.tmp, port=RELEASE_API_PORT)
        config = _release_config(self.tmp)
        ok, port, gap = verify_kubeconfig_identity(config, runner)
        self.assertTrue(ok)
        self.assertEqual(port, RELEASE_API_PORT)
        self.assertEqual(gap, "")
        joined = " ".join(arg for _, args, _ in runner.calls for arg in args)
        self.assertIn(str(self.tmp.resolve()), joined)
        self.assertIn("kind-offscreen-release", joined)

    def test_context_mismatch_blocks_kube_verification(self) -> None:
        runner = _kind_bootstrap_runner(self.tmp, port=RELEASE_API_PORT)
        config = _release_config(self.tmp, context="kind-wrong")
        ok, _, gap = verify_kubeconfig_identity(config, runner)
        self.assertFalse(ok)
        self.assertIn("allowlist", gap)

    def test_release_port_enforced(self) -> None:
        runner = _kind_bootstrap_runner(self.tmp, port=RELEASE_API_PORT + 1)
        config = _release_config(self.tmp)
        ok, _, gap = verify_kubeconfig_identity(config, runner)
        self.assertFalse(ok)
        self.assertIn("requires loopback port", gap)


class DiscoverKindTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(__file__).resolve().parent / "_fixture_kubeconfig_release.json"
        self.tmp.write_text("{}", encoding="utf-8")

    def tearDown(self) -> None:
        if self.tmp.exists():
            self.tmp.unlink()

    def test_kind_nodes_and_docker_label(self) -> None:
        from runtime import KIND_PROFILE_BY_CONTEXT

        profile = KIND_PROFILE_BY_CONTEXT["kind-offscreen-release"]
        runner = _kind_bootstrap_runner(self.tmp)

        def combined_runner(
            command: str,
            args: list[str],
            *,
            timeout_s: float = 2.5,
        ) -> CommandOutcome:
            if command == "docker" and "inspect" in args:
                runner.calls.append((command, list(args), timeout_s))
                return CommandOutcome(ok=True, status=0, stdout="offscreen-release\n", stderr="")
            return runner(command, args, timeout_s=timeout_s)

        nodes, gap = discover_kind_inventory(profile, combined_runner, docker_context="default")
        self.assertEqual(gap, "")
        self.assertEqual(
            nodes,
            ["offscreen-release-control-plane", "offscreen-release-worker"],
        )


class DockerSnapshotTest(unittest.TestCase):
    def setUp(self) -> None:
        self.clock = InjectableClock(boot_id="boot-runtime", monotonic_ns=lambda: 9_000_000)

    def _inspect_line(self, full_id: str, name: str) -> str:
        return f"{full_id}\t/{name}\t2026-01-01T00:00:00.000000000Z\trunning\timg:tag\n"

    def _stats_line(self, used: str, cache: str = "") -> str:
        payload = {"MemUsage": f"{used} / 2 GiB", "CPUPerc": "1.23%", "PIDs": "2"}
        if cache:
            payload["Cache"] = cache
        return json.dumps(payload)

    def test_happy_path_records_without_secrets(self) -> None:
        responses: dict[tuple[str, tuple[str, ...]], CommandOutcome] = {}
        responses[("docker", ("--context", "default", "ps", "--no-trunc", "--format"))] = (
            CommandOutcome(
                ok=True,
                status=0,
                stdout=f"{SHORT_A}\tfoo\trunning\n",
                stderr="",
            )
        )

        def runner(command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
            if command == "docker" and args[:3] == ["--context", "default", "ps"]:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=f"{SHORT_A}\tfoo\trunning\n",
                    stderr="",
                )
            if command == "docker" and "inspect" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=self._inspect_line(FULL_ID_A, "foo"),
                    stderr="",
                )
            if command == "docker" and "stats" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=self._stats_line("100 MiB", "10 MiB") + "\n",
                    stderr="",
                )
            return CommandOutcome(ok=False, status=1, stdout="", stderr="")

        config = RuntimeConfig(
            docker_context="default",
            kubeconfig_path="/tmp/unused-kubeconfig",
            kube_context="kind-offscreen-release",
            installation_id=INSTALLATION_ID,
        )
        collector = DockerSnapshotCollector(config, run=runner)
        records, _, state, kube_state = collector.collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=True,
        )
        self.assertEqual(state, DockerAccessState.OK)
        self.assertEqual(kube_state, KubeProbeState.VERIFIED)
        snapshot = next(r for r in records if r["kind"] == "docker_snapshot")
        self.assertEqual(snapshot["docker"]["containerId"], FULL_ID_A)
        self.assertEqual(snapshot["stats"]["memWorkingSetBytes"], 90 * 1024 * 1024)
        encode_record(snapshot)
        for forbidden in FORBIDDEN_PERSISTENCE_KEYS:
            self.assertNotIn(forbidden, json.dumps(snapshot))

    def test_docker_absent(self) -> None:
        def runner(command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
            return CommandOutcome(ok=False, status=None, stdout="", stderr="", missing=True)

        config = _release_config(Path("/tmp/kubeconfig-missing"))
        collector = DockerSnapshotCollector(config, run=runner)
        records, _, state, _ = collector.collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=False,
        )
        self.assertEqual(state, DockerAccessState.DAEMON_ABSENT)
        self.assertEqual(records[0]["coverage"]["dockerAccessState"], "daemon_absent")

    def test_malformed_ps_row_partial_coverage(self) -> None:
        def runner(command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
            if "ps" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=f"not-an-id\tfoo\trunning\n",
                    stderr="",
                )
            return CommandOutcome(ok=False, status=1, stdout="", stderr="")

        collector = DockerSnapshotCollector(_release_config(Path("/tmp/k")), run=runner)
        records, _, state, _ = collector.collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=True,
        )
        self.assertEqual(state, DockerAccessState.NO_CONTAINERS)

    def test_missing_inspect_partial_response(self) -> None:
        def runner(command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
            if "ps" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=f"{SHORT_A}\tfoo\trunning\n",
                    stderr="",
                )
            if "inspect" in args:
                return CommandOutcome(ok=False, status=1, stdout="", stderr="denied")
            return CommandOutcome(ok=False, status=1, stdout="", stderr="")

        collector = DockerSnapshotCollector(_release_config(Path("/tmp/k")), run=runner)
        records, _, state, _ = collector.collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=True,
        )
        self.assertEqual(state, DockerAccessState.OK)
        self.assertTrue(any(r.get("coverage", {}).get("partialDockerSnapshot") for r in records))

    def test_duplicate_names_flagged(self) -> None:
        def runner(command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
            if "ps" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=f"{SHORT_A}\tsame\trunning\n{SHORT_B}\tsame\trunning\n",
                    stderr="",
                )
            if "inspect" in args and SHORT_A in args[-1]:
                return CommandOutcome(
                    ok=True, status=0, stdout=self._inspect_line(FULL_ID_A, "same"), stderr=""
                )
            if "inspect" in args:
                return CommandOutcome(
                    ok=True, status=0, stdout=self._inspect_line(FULL_ID_B, "same"), stderr=""
                )
            if "stats" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=self._stats_line("10 MiB") + "\n",
                    stderr="",
                )
            return CommandOutcome(ok=False, status=1, stdout="", stderr="")

        collector = DockerSnapshotCollector(_release_config(Path("/tmp/k")), run=runner)
        records, _, _, _ = collector.collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=True,
        )
        snapshots = [r for r in records if r["kind"] == "docker_snapshot"]
        self.assertEqual(len(snapshots), 2)
        self.assertTrue(all(s["docker"]["duplicateName"] for s in snapshots))

    def test_stale_identity_when_started_at_changes(self) -> None:
        def runner(command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
            if "ps" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=f"{SHORT_A}\tfoo\trunning\n",
                    stderr="",
                )
            if "inspect" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=self._inspect_line(FULL_ID_A, "foo"),
                    stderr="",
                )
            if "stats" in args:
                return CommandOutcome(
                    ok=True,
                    status=0,
                    stdout=self._stats_line("10 MiB") + "\n",
                    stderr="",
                )
            return CommandOutcome(ok=False, status=1, stdout="", stderr="")

        collector = DockerSnapshotCollector(_release_config(Path("/tmp/k")), run=runner)
        records, _, _, _ = collector.collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=True,
            prior_container_started_at={FULL_ID_A: "2025-01-01T00:00:00Z"},
        )
        snapshot = next(r for r in records if r["kind"] == "docker_snapshot")
        self.assertTrue(snapshot["docker"]["staleIdentity"])


class VerifyLocalRuntimeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(__file__).resolve().parent / "_fixture_kubeconfig_verify.json"
        self.tmp.write_text("{}", encoding="utf-8")

    def tearDown(self) -> None:
        if self.tmp.exists():
            self.tmp.unlink()

    def test_context_mismatch_zero_kube_probes(self) -> None:
        runner = RecordingRunner({})
        config = _release_config(self.tmp, context="kind-foreign-context")
        report = verify_local_runtime(config, runner)
        self.assertFalse(report["kubeProbesPermitted"])
        self.assertIn("allowlist", report["gaps"][0])
        self.assertEqual(count_kubectl_probes(runner.calls), 0)

    def test_verified_runtime_permits_kube(self) -> None:
        runner = _kind_bootstrap_runner(self.tmp, port=RELEASE_API_PORT)

        def combined_runner(
            command: str,
            args: list[str],
            *,
            timeout_s: float = 2.5,
        ) -> CommandOutcome:
            if command == "docker" and "inspect" in args:
                runner.calls.append((command, list(args), timeout_s))
                return CommandOutcome(ok=True, status=0, stdout="offscreen-release\n", stderr="")
            return runner(command, args, timeout_s=timeout_s)

        config = _release_config(self.tmp)
        report = verify_local_runtime(config, combined_runner)
        self.assertTrue(report["kubeProbesPermitted"])
        self.assertEqual(report["apiServerPort"], RELEASE_API_PORT)
        self.assertEqual(count_kubectl_probes(runner.calls), 0)

    def test_allowlist_exact_contexts(self) -> None:
        self.assertEqual(
            ALLOWED_KUBE_CONTEXTS,
            frozenset({"kind-offscreen-release"}),
        )


def _python(code: str) -> list[str]:
    return [sys.executable, "-c", code]


def _terminated(pid: int, within_s: float = 3.0) -> bool:
    """True once pid no longer exists or is a zombie awaiting its (non-test) parent."""
    deadline = time.monotonic() + within_s
    while time.monotonic() < deadline:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return True
        try:
            if Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0] == "Z":
                return True
        except (OSError, IndexError):
            return True
        time.sleep(0.02)
    return False


class BoundedCommandTest(unittest.TestCase):
    """run_bounded_command against real local Python children."""

    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="offscreen-bounded-command-"))
        self.pid_file = self.tmp / "pids"

    def tearDown(self) -> None:
        runtime._unconfirmed_command = None
        runtime._group_signal_failed = False

    def _pids(self) -> list[int]:
        return [int(line) for line in self.pid_file.read_text().split()]

    def _kill_recorded(self) -> None:
        """Teardown: SIGKILL every recorded process that a failing assertion left behind."""
        for pid in self._pids() if self.pid_file.exists() else []:
            try:
                os.kill(pid, 9)
            except ProcessLookupError:
                pass
            _terminated(pid)

    def _record_pid(self) -> str:
        return f"import os; open({str(self.pid_file)!r}, 'a').write(f'{{os.getpid()}}\\n')\n"

    def test_normal_stdout_stderr_and_exit(self) -> None:
        outcome = run_bounded_command(
            _python("import sys; sys.stdout.write('out'); sys.stderr.write('err')"), timeout_s=10
        )
        self.assertTrue(outcome.ok)
        self.assertEqual((outcome.status, outcome.stdout, outcome.stderr), (0, "out", "err"))

    def test_nonzero_exit_keeps_complete_output_and_fails(self) -> None:
        outcome = run_bounded_command(
            _python("import sys; print('partial'); sys.stderr.write('denied'); sys.exit(3)"),
            timeout_s=10,
        )
        self.assertFalse(outcome.ok)
        self.assertEqual((outcome.status, outcome.stderr), (3, "denied"))
        self.assertFalse(outcome.timed_out or outcome.output_truncated or outcome.missing)

    def test_missing_executable(self) -> None:
        outcome = run_bounded_command(["/nonexistent/offscreen-command"], timeout_s=5)
        self.assertTrue(outcome.missing)
        self.assertFalse(outcome.ok)

    def test_stdin_delivered_to_exact_eof(self) -> None:
        payload = bytes(range(256)) * 1200  # 300 KiB, larger than a pipe buffer
        outcome = run_bounded_command(
            _python(
                "import sys, hashlib; d = sys.stdin.buffer.read(); "
                "print(len(d), hashlib.sha256(d).hexdigest())"
            ),
            timeout_s=10,
            stdin_bytes=payload,
        )
        self.assertTrue(outcome.ok, outcome)
        expected = [str(len(payload)), hashlib.sha256(payload).hexdigest()]
        self.assertEqual(outcome.stdout.split(), expected)

    def test_child_writing_while_consuming_stdin_does_not_deadlock(self) -> None:
        payload = b"0123456789abcdef" * 65536  # 1 MiB echoed back while still being written
        code = (
            "import sys\n"
            "while chunk := sys.stdin.buffer.read1(4096):\n"
            "    sys.stdout.buffer.write(chunk); sys.stdout.flush()\n"
        )
        started = time.monotonic()
        outcome = run_bounded_command(_python(code), timeout_s=10, stdin_bytes=payload)
        self.assertTrue(outcome.ok, outcome.stderr)
        self.assertEqual(outcome.stdout.encode(), payload)
        self.assertLess(time.monotonic() - started, 5)

    def test_early_stdin_closure(self) -> None:
        outcome = run_bounded_command(
            _python("import os, sys; os.close(0); print('done')"),
            timeout_s=10,
            stdin_bytes=b"x" * (1024 * 1024),
        )
        self.assertTrue(outcome.ok, outcome)
        self.assertEqual(outcome.stdout.strip(), "done")

    def _flood(self, streams: str, *, budget: int = 1000) -> None:
        code = self._record_pid() + (
            "import sys\n"
            f"targets = [s.buffer for s in ({streams},)]\n"
            "while True:\n"
            "    for t in targets: t.write(b'x' * 512); t.flush()\n"
        )
        started = time.monotonic()
        outcome = run_bounded_command(_python(code), timeout_s=10, max_output_bytes=budget)
        self.assertLess(time.monotonic() - started, 3, "overflow must end before the timeout")
        self.assertTrue(outcome.output_truncated)
        self.assertFalse(outcome.ok or outcome.timed_out)
        self.assertEqual((outcome.stdout, outcome.stderr), ("", ""))
        self.assertTrue(all(_terminated(pid) for pid in self._pids()))

    def test_stdout_flood_overflows_and_is_killed(self) -> None:
        self._flood("sys.stdout")

    def test_stderr_flood_overflows_and_is_killed(self) -> None:
        self._flood("sys.stderr")

    def test_combined_streams_share_one_budget(self) -> None:
        self._flood("sys.stdout, sys.stderr", budget=700)  # 512 + 512 > 700, each alone < 700

    def test_exact_budget_is_complete_and_one_more_byte_overflows(self) -> None:
        def run(total: int):
            code = (
                "import sys\n"
                f"sys.stdout.write('o' * {total - 400}); sys.stdout.flush()\n"
                "sys.stderr.write('e' * 400)\n"
            )
            return run_bounded_command(_python(code), timeout_s=10, max_output_bytes=1000)

        exact = run(1000)
        self.assertTrue(exact.ok, exact)
        self.assertEqual((len(exact.stdout), len(exact.stderr)), (600, 400))
        over = run(1001)
        self.assertFalse(over.ok)
        self.assertTrue(over.output_truncated)

    def test_hung_child_ignoring_sigterm_times_out_and_is_killed(self) -> None:
        code = self._record_pid() + (
            "import signal, time\n"
            "signal.signal(signal.SIGTERM, signal.SIG_IGN)\n"
            "time.sleep(60)\n"
        )
        started = time.monotonic()
        outcome = run_bounded_command(_python(code), timeout_s=0.5)
        self.assertLess(time.monotonic() - started, 2.5)
        self.assertTrue(outcome.timed_out)
        self.assertFalse(outcome.ok)
        self.assertTrue(_terminated(self._pids()[0]))

    def test_descendant_holding_inherited_pipes_is_killed_with_the_group(self) -> None:
        grandchild = self._record_pid() + "import time; time.sleep(60)\n"
        code = self._record_pid() + (
            "import subprocess, sys\n"
            f"subprocess.Popen([sys.executable, '-c', {grandchild!r}])\n"
            "import time; time.sleep(0.2)\n"
            "print('leader exits; the grandchild keeps stdout open')\n"
        )
        started = time.monotonic()
        outcome = run_bounded_command(_python(code), timeout_s=1.0)
        self.assertLess(time.monotonic() - started, 3)
        self.assertTrue(outcome.timed_out)
        self.assertEqual(outcome.stdout, "")
        pids = self._pids()
        self.assertEqual(len(pids), 2)
        self.assertTrue(all(_terminated(pid) for pid in pids))

    def test_timeout_while_both_streams_are_active(self) -> None:
        code = (
            "import sys, time\n"
            "while True:\n"
            "    sys.stdout.write('o\\n'); sys.stdout.flush()\n"
            "    sys.stderr.write('e\\n'); sys.stderr.flush()\n"
            "    time.sleep(0.01)\n"
        )
        outcome = run_bounded_command(_python(code), timeout_s=0.5)
        self.assertTrue(outcome.timed_out)
        self.assertFalse(outcome.ok or outcome.output_truncated)
        self.assertEqual((outcome.stdout, outcome.stderr), ("", ""))

    def test_unconfirmed_termination_refuses_further_commands(self) -> None:
        with unittest.mock.patch.object(
            subprocess.Popen, "wait", side_effect=subprocess.TimeoutExpired("cmd", 1.0)
        ):
            with self.assertRaises(CommandCleanupError):
                run_bounded_command(_python("import time; time.sleep(60)"), timeout_s=0.2)
        unconfirmed = runtime._unconfirmed_command
        self.assertIsNotNone(unconfirmed)
        with unittest.mock.patch.object(subprocess.Popen, "poll", return_value=None):
            with self.assertRaises(CommandCleanupError):
                run_bounded_command(_python("print('never started')"), timeout_s=5)
        unconfirmed.wait(timeout=5)  # SIGKILL was sent; the real child is reapable
        admitted = run_bounded_command(_python("print('admitted')"), timeout_s=5)
        self.assertEqual(admitted.stdout.strip(), "admitted")
        self.assertIsNone(runtime._unconfirmed_command)

    def test_incomplete_or_nonzero_outcome_cannot_be_ok(self) -> None:
        for flag in ("timed_out", "missing", "output_truncated"):
            with self.assertRaises(ValueError):
                CommandOutcome(ok=True, status=0, stdout="", stderr="", **{flag: True})
        for status in (None, 1, -9):
            with self.assertRaises(ValueError):
                CommandOutcome(ok=True, status=status, stdout="", stderr="")

    def _spawned(self) -> "unittest.mock._patch":
        """Record every Popen the runner creates, to inspect its pipes and reaping."""
        self.spawned: list[subprocess.Popen] = []
        real_popen = subprocess.Popen
        spawned = self.spawned

        class RecordingPopen(real_popen):  # type: ignore[misc, valid-type]
            def __init__(self, *args, **kwargs) -> None:
                super().__init__(*args, **kwargs)
                spawned.append(self)

        return unittest.mock.patch.object(runtime.subprocess, "Popen", RecordingPopen)

    def test_setup_failure_after_spawn_kills_reaps_and_closes(self) -> None:
        code = "import time; time.sleep(60)\n"

        def failing_selector() -> None:
            raise OSError("selector setup failed")

        with self._spawned(), unittest.mock.patch.object(
            runtime.selectors, "DefaultSelector", failing_selector
        ):
            started = time.monotonic()
            outcome = run_bounded_command(_python(code), timeout_s=10, stdin_bytes=b"ids\n")
        self.assertLess(time.monotonic() - started, 3)
        self.assertFalse(outcome.ok or outcome.timed_out or outcome.output_truncated)
        self.assertEqual((outcome.status, outcome.stdout, outcome.stderr), (None, "", ""))
        (proc,) = self.spawned
        self.assertEqual(proc.returncode, -9)  # reaped after the group SIGKILL
        self.assertTrue(proc.stdin.closed and proc.stdout.closed and proc.stderr.closed)
        self.assertTrue(_terminated(proc.pid))
        self.assertIsNone(runtime._unconfirmed_command)

    def test_child_that_closes_its_output_but_stays_alive_times_out(self) -> None:
        code = self._record_pid() + "import os, time; os.close(1); os.close(2); time.sleep(60)\n"
        started = time.monotonic()
        outcome = run_bounded_command(_python(code), timeout_s=0.5)
        self.assertLess(time.monotonic() - started, 2.5)
        self.assertTrue(outcome.timed_out)
        self.assertTrue(_terminated(self._pids()[0]))

    def test_output_readiness_seen_after_the_deadline_is_a_timeout(self) -> None:
        real_selector = runtime.selectors.DefaultSelector

        class LateSelector(real_selector):  # type: ignore[misc, valid-type]
            def select(self, timeout=None):
                time.sleep(0.6)  # wake after the 0.3 s deadline
                return super().select(0)

        # "pass": both EOFs and the exit arrive in one late batch, the case a loop-top check misses.
        for code in ("pass", "print('complete')"):
            with self.subTest(code), unittest.mock.patch.object(
                runtime.selectors, "DefaultSelector", LateSelector
            ):
                outcome = run_bounded_command(_python(code), timeout_s=0.3)
            self.assertTrue(outcome.timed_out)
            self.assertFalse(outcome.ok)
            self.assertEqual(outcome.stdout, "")

    def test_exit_observed_after_the_deadline_is_a_timeout(self) -> None:
        real_waitid = os.waitid

        def late_waitid(*args):
            time.sleep(0.6)  # the child already exited 0; we observe it after the deadline
            return real_waitid(*args)

        with unittest.mock.patch.object(runtime.os, "waitid", late_waitid):
            outcome = run_bounded_command(_python("print('complete')"), timeout_s=0.3)
        self.assertTrue(outcome.timed_out)
        self.assertEqual(outcome.stdout, "")

    def test_failed_group_signal_still_closes_pipes_and_fences(self) -> None:
        code = self._record_pid() + "import time; time.sleep(60)\n"

        def refused_killpg(pgid: int, sig: int) -> None:
            raise PermissionError("signal refused")

        with self._spawned(), unittest.mock.patch.object(runtime.os, "killpg", refused_killpg):
            with self.assertRaises(CommandCleanupError):
                run_bounded_command(_python(code), timeout_s=0.3)
        (proc,) = self.spawned
        self.assertTrue(proc.stdout.closed and proc.stderr.closed)
        self.assertIs(runtime._unconfirmed_command, proc)
        proc.kill()
        proc.wait(timeout=5)
        # Even once the command itself is reaped, the refused group signal keeps the fence.
        with self.assertRaises(CommandCleanupError):
            run_bounded_command(_python("print('refused')"), timeout_s=5)

    def test_refused_group_signal_after_a_successful_exit_is_disclosed_and_fenced(self) -> None:
        # The leader exits 0 with complete output; a same-group descendant stays alive with its
        # output pipes closed, so only the group signal could have ended it.
        descendant = "import time; time.sleep(60)\n"
        code = self._record_pid() + (
            "import subprocess, sys\n"
            f"d = subprocess.Popen([sys.executable, '-c', {descendant!r}], "
            "stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n"
            f"open({str(self.pid_file)!r}, 'a').write(f'{{d.pid}}\\n')\n"
            "print('complete')\n"
        )
        signalled: list[int] = []

        def refused_killpg(pgid: int, sig: int) -> None:
            signalled.append(pgid)
            raise PermissionError("signal refused")

        self.addCleanup(self._kill_recorded)
        with self._spawned(), unittest.mock.patch.object(runtime.os, "killpg", refused_killpg):
            with self.assertRaises(CommandCleanupError):
                run_bounded_command(_python(code), timeout_s=10)
            leader_pid, descendant_pid = self._pids()
            (proc,) = self.spawned
            self.assertEqual(proc.returncode, 0)  # the direct child was reaped
            self.assertTrue(proc.stdout.closed and proc.stderr.closed)
            self.assertIsNone(runtime._unconfirmed_command)
            self.assertFalse(_terminated(descendant_pid, within_s=0.2))  # the descendant lives
            with self.assertRaises(CommandCleanupError):
                run_bounded_command(_python("print('refused')"), timeout_s=5)
        self.assertEqual(signalled, [leader_pid])  # the reaped group id is never retried
        self.assertEqual(len(self.spawned), 1)  # the refused command was never launched


if __name__ == "__main__":
    unittest.main()