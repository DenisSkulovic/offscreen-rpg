#!/usr/bin/env python3
"""Unit tests for explicit local runtime discovery and docker snapshots (INF45 T01)."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import unittest.mock
from pathlib import Path
from typing import Any

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from docker_fixtures import (  # noqa: E402
    CONTROL_PLANE,
    RELEASE_API_BINDING,
    RELEASE_CLUSTER,
    WORKER,
    FakeContainer,
    FakeDocker,
    kind_node,
)
from kube import default_cgroup_stdin_runner  # noqa: E402
from records import InjectableClock, build_scope_id, encode_record, new_collector_session  # noqa: E402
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
    DOCKER_CONTEXT_HOST_FORMAT,
    DOCKER_INSPECT_FORMAT,
    KindInventory,
    KindNode,
    default_command_runner,
    parse_byte_quantity,
    parse_docker_mem_usage_pair,
    parse_docker_stats_json,
    verify_kubeconfig_identity,
    verify_local_runtime,
    FORBIDDEN_PERSISTENCE_KEYS,
)

INSTALLATION_ID = "install-runtime-test"
BOOT_ID = "boot-runtime"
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


def _kubeconfig_runner(
    kube_path: Path,
    *,
    port: int = RELEASE_API_PORT,
    context: str = "kind-offscreen-release",
) -> RecordingRunner:
    return RecordingRunner(
        {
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
                stdout=_kubeconfig_view(context, "kind-offscreen-release", port),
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
        """REC-11."""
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
        runner = _kubeconfig_runner(self.tmp, port=RELEASE_API_PORT)
        config = _release_config(self.tmp)
        ok, port, gap = verify_kubeconfig_identity(config, runner)
        self.assertTrue(ok)
        self.assertEqual(port, RELEASE_API_PORT)
        self.assertEqual(gap, "")
        joined = " ".join(arg for _, args, _ in runner.calls for arg in args)
        self.assertIn(str(self.tmp.resolve()), joined)
        self.assertIn("kind-offscreen-release", joined)

    def test_context_mismatch_blocks_kube_verification(self) -> None:
        """REC-42."""
        runner = _kubeconfig_runner(self.tmp, port=RELEASE_API_PORT)
        config = _release_config(self.tmp, context="kind-wrong")
        ok, _, gap = verify_kubeconfig_identity(config, runner)
        self.assertFalse(ok)
        self.assertIn("allowlist", gap)

    def test_release_port_enforced(self) -> None:
        """REC-42."""
        runner = _kubeconfig_runner(self.tmp, port=RELEASE_API_PORT + 1)
        config = _release_config(self.tmp)
        ok, _, gap = verify_kubeconfig_identity(config, runner)
        self.assertFalse(ok)
        self.assertIn("requires loopback port", gap)


class _FakeDockerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.docker = FakeDocker()
        self.addCleanup(self.docker.close)
        self.clock = InjectableClock(monotonic_ns=lambda: 9_000_000)

    def _collector(self, context: str = "local") -> DockerSnapshotCollector:
        config = RuntimeConfig(
            docker_context=context,
            kubeconfig_path="/tmp/unused-kubeconfig",
            kube_context="kind-offscreen-release",
            installation_id=INSTALLATION_ID,
            boot_id=BOOT_ID,
        )
        return DockerSnapshotCollector(config, run=self.docker)

    def _cycle(self, collector: DockerSnapshotCollector):
        return collector.collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=True,
        )


class DockerEndpointTest(_FakeDockerTest):
    """Proofs 1-4: a local Unix socket only, named explicitly, never re-resolved mid-cycle."""

    def test_local_unix_socket_context_binds_every_daemon_command(self) -> None:
        """REC-37, REC-39."""
        host = self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "app")])
        records, _, state, _ = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.OK)
        self.assertEqual(
            self.docker.calls[0], ["context", "inspect", "local", "--format", DOCKER_CONTEXT_HOST_FORMAT]
        )
        daemon_calls = self.docker.calls[1:]
        self.assertEqual([args[2] for args in daemon_calls], ["info", "ps", "inspect", "stats", "info"])
        self.assertTrue(all(args[:2] == ["--host", host] for args in daemon_calls))
        self.assertFalse([args for args in self.docker.calls if "--context" in args])
        snapshot = next(r for r in records if r["kind"] == "docker_snapshot")
        self.assertEqual(snapshot["docker"]["context"], "local")
        self.assertNotIn(host, json.dumps(records))  # the endpoint is never persisted

    def test_non_local_or_malformed_endpoints_refuse_without_daemon_commands(self) -> None:
        """REC-37, REC-38."""
        regular_file = Path(self.docker.local_socket("probe").removeprefix("unix://")).parent / "f"
        regular_file.write_text("", encoding="utf-8")
        cases = {
            '"tcp://127.0.0.1:2375"': "unreadable",
            '"ssh://user@remote"': "unreadable",
            '"npipe:////./pipe/docker_engine"': "unreadable",
            '"unix://relative/docker.sock"': "unreadable",
            '"unix:///tmp/../tmp/docker.sock"': "unreadable",
            '"unix:///run/docker\\u0000.sock"': "unreadable",
            '"unix:///run/docker\\ud800.sock"': "unreadable",
            '"unix:///run/docker\\n.sock"': "unreadable",
            '"unix:///nonexistent/offscreen/docker.sock"': "daemon_absent",
            json.dumps(f"unix://{regular_file}"): "daemon_absent",
            "not json": "unreadable",
            '{"Host": "unix:///var/run/docker.sock"}': "unreadable",
            '""': "unreadable",
        }
        for stdout, expected in cases.items():
            with self.subTest(stdout):
                self.docker.calls.clear()
                self.docker.overrides[("context", "inspect")] = CommandOutcome(
                    ok=True, status=0, stdout=stdout + "\n", stderr=""
                )
                records, _, state, _ = self._cycle(self._collector())
                self.assertEqual(state.value, expected)
                self.assertEqual([r["kind"] for r in records], ["coverage"])
                self.assertEqual(records[0]["coverage"]["dockerAccessState"], expected)
                self.assertEqual(self.docker.daemon_calls(), [])

    def test_invalid_context_name_runs_nothing(self) -> None:
        for context in ("-H", "--host=tcp://x", ""):
            with self.subTest(context):
                records, _, state, _ = self._cycle(self._collector(context))
                self.assertEqual(state, DockerAccessState.UNREADABLE)
                self.assertEqual(self.docker.calls, [])

    def test_missing_or_refused_daemon_identity_refuses_container_commands(self) -> None:
        """REC-40."""
        self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "app")])
        cases = {
            '""': "unreadable",
            '"bad id with spaces"': "unreadable",
            "null": "unreadable",
        }
        for stdout, expected in cases.items():
            with self.subTest(stdout):
                self.docker.calls.clear()
                self.docker.overrides = {
                    ("--host",): CommandOutcome(ok=True, status=0, stdout=stdout, stderr="")
                }
                _, _, state, _ = self._cycle(self._collector())
                self.assertEqual(state.value, expected)
                self.assertEqual([args[2] for args in self.docker.daemon_calls()], ["info"])
        self.docker.overrides = {
            ("--host",): CommandOutcome(ok=False, status=1, stdout="", stderr="permission denied")
        }
        _, _, state, _ = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.DENIED)

    def test_context_mutation_after_resolution_cannot_redirect_the_cycle(self) -> None:
        """REC-39."""
        first = self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "app")])
        other = self.docker.local_socket("other")
        self.docker.daemon_ids[other] = "daemon-b"
        self.docker.containers[other] = [FakeContainer(FULL_ID_B, "other")]

        def repoint(args: list[str]) -> None:
            if args[2:3] == ["info"]:
                self.docker.contexts["local"] = other  # the context changes mid-cycle

        self.docker.before = repoint
        records, _, _, _ = self._cycle(self._collector())
        self.assertTrue(all(args[1] == first for args in self.docker.daemon_calls()))
        snapshots = [r for r in records if r["kind"] == "docker_snapshot"]
        self.assertEqual([s["docker"]["containerId"] for s in snapshots], [FULL_ID_A])

    def test_ambient_connection_overrides_never_reach_runtime_commands(self) -> None:
        """REC-39."""
        tmp = Path(tempfile.mkdtemp(prefix="offscreen-fake-docker-"))
        self.addCleanup(shutil.rmtree, tmp, True)
        fake = tmp / "docker"
        fake.write_text(
            f"#!{sys.executable}\n"
            "import json, os, sys\n"
            "keys = [k for k in os.environ if k.startswith('DOCKER_')]\n"
            "print(json.dumps({'argv': sys.argv[1:], 'env': {k: os.environ[k] for k in keys},"
            " 'stdin': sys.stdin.read()}))\n",
            encoding="utf-8",
        )
        fake.chmod(0o755)
        ambient = {
            "PATH": f"{tmp}{os.pathsep}{os.environ.get('PATH', '')}",
            "DOCKER_HOST": "tcp://remote.example:2376",
            "DOCKER_CONTEXT": "remote",
            "DOCKER_TLS": "1",
            "DOCKER_TLS_VERIFY": "1",
            "DOCKER_CERT_PATH": "/remote/certs",
            "DOCKER_CONFIG": str(tmp / "config"),
        }
        with unittest.mock.patch.dict(os.environ, ambient):
            plain = default_command_runner("docker", ["--host", "unix:///run/x.sock", "info"])
            piped = default_cgroup_stdin_runner(
                "docker", ["--host", "unix:///run/x.sock", "exec"], timeout_s=5, stdin_text="ids\n"
            )
        for outcome in (plain, piped):
            self.assertTrue(outcome.ok, outcome)
            seen = json.loads(outcome.stdout)
            self.assertEqual(seen["env"], {"DOCKER_CONFIG": str(tmp / "config")})
            self.assertEqual(seen["argv"][:2], ["--host", "unix:///run/x.sock"])
        self.assertEqual(json.loads(piped.stdout)["stdin"], "ids\n")


class DockerSnapshotTest(_FakeDockerTest):
    def test_happy_path_records_without_secrets(self) -> None:
        """REC-6, REC-63."""
        self.docker.add_daemon(
            "local", "daemon-a", [FakeContainer(FULL_ID_A, "foo", mem_usage="100 MiB / 2 GiB")]
        )
        records, _, state, kube_state = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.OK)
        self.assertEqual(kube_state, KubeProbeState.VERIFIED)
        snapshot = next(r for r in records if r["kind"] == "docker_snapshot")
        self.assertEqual(snapshot["docker"]["containerId"], FULL_ID_A)
        self.assertEqual(snapshot["stats"]["memUsageUsedBytes"], 100 * 1024 * 1024)
        self.assertIs(snapshot["docker"]["idResolved"], True)  # kept for v1 readers
        encode_record(snapshot)
        for forbidden in FORBIDDEN_PERSISTENCE_KEYS:
            self.assertNotIn(forbidden, json.dumps(snapshot))

    def test_docker_cli_absent(self) -> None:
        """REC-17."""
        def runner(command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
            return CommandOutcome(ok=False, status=None, stdout="", stderr="", missing=True)

        config = _release_config(Path("/tmp/kubeconfig-missing"))
        records, _, state, _ = DockerSnapshotCollector(config, run=runner).collect_snapshots(
            clock=self.clock,
            collector_session=new_collector_session(),
            sequence_start=0,
            kube_verified=False,
        )
        self.assertEqual(state, DockerAccessState.DAEMON_ABSENT)
        self.assertEqual(records[0]["coverage"]["dockerAccessState"], "daemon_absent")
        self.assertEqual(records[0]["scopeId"], build_scope_id(INSTALLATION_ID, BOOT_ID, "docker:default"))

    def test_short_malformed_or_mismatched_ids_are_never_attributed(self) -> None:
        """REC-10: Proof 8: only a full ID that inspect confirms becomes a sample; stats use it."""
        host = self.docker.add_daemon(
            "local", "daemon-a", [FakeContainer(FULL_ID_A, "good"), FakeContainer(FULL_ID_B, "b")]
        )
        listing = (
            f"{FULL_ID_A}\tgood\trunning\n"
            f"{SHORT_B}\tshort\trunning\n"
            f"{FULL_ID_A.upper()}\tupper\trunning\n"
            f"sha256:{FULL_ID_B}\tprefixed\trunning\n"
            f"{FULL_ID_B}\tmismatched\trunning\n"
            "garbage\n"
        )
        self.docker.overrides[("--host", host, "ps")] = CommandOutcome(
            ok=True, status=0, stdout=listing, stderr=""
        )
        mismatched = CommandOutcome(
            ok=True,
            status=0,
            stdout=f"{'e' * 64}\t/b\t2026-01-01T00:00:00Z\trunning\timg\n",
            stderr="",
        )
        self.docker.overrides[("--host", host, "inspect", "--format", DOCKER_INSPECT_FORMAT, FULL_ID_B)] = mismatched
        records, _, state, _ = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.OK)
        snapshots = [r for r in records if r["kind"] == "docker_snapshot"]
        self.assertEqual([s["docker"]["containerId"] for s in snapshots], [FULL_ID_A])
        self.assertTrue(any(r.get("coverage", {}).get("partialDockerSnapshot") for r in records))
        inspected = [args[-1] for args in self.docker.daemon_calls() if args[2] == "inspect"]
        self.assertEqual(inspected, [FULL_ID_A, FULL_ID_B])  # never a short or malformed ref
        stats = [args[-1] for args in self.docker.daemon_calls() if args[2] == "stats"]
        self.assertEqual(stats, [FULL_ID_A])

    def test_stats_must_name_exactly_the_requested_full_id(self) -> None:
        """REC-10: H03: measurements are attributed only from one object whose ID is the full ID asked."""
        host = self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "app")])
        measure = {"MemUsage": "999MiB / 1GiB", "CPUPerc": "9%", "PIDs": "9"}
        line = lambda **ident: json.dumps({**ident, **measure})  # noqa: E731
        cases = {
            "other full ID": line(ID=FULL_ID_B),
            "short ID": line(ID=FULL_ID_A[:12]),
            "no ID": line(),
            "multiple rows": line(ID=FULL_ID_A) + "\n" + line(ID=FULL_ID_B),
            "same row twice": line(ID=FULL_ID_A) + "\n" + line(ID=FULL_ID_A),
            "not an object": json.dumps([{"ID": FULL_ID_A, **measure}]),
            "malformed": line(ID=FULL_ID_A)[:-5],
        }
        for case, stdout in cases.items():
            with self.subTest(case):
                self.docker.overrides[("--host", host, "stats")] = CommandOutcome(
                    ok=True, status=0, stdout=stdout + "\n", stderr=""
                )
                records, _, _, _ = self._cycle(self._collector())
                (snapshot,) = [r for r in records if r["kind"] == "docker_snapshot"]
                self.assertIsNone(snapshot["stats"])
                self.assertEqual(snapshot["coverage"], {"statsUnreadable": True})
                self.assertTrue(any(r.get("coverage", {}).get("partialDockerSnapshot") for r in records))
        del self.docker.overrides[("--host", host, "stats")]
        records, _, _, _ = self._cycle(self._collector())
        (snapshot,) = [r for r in records if r["kind"] == "docker_snapshot"]
        self.assertEqual(snapshot["stats"]["pids"], 3)  # the fake's own, matching full ID
        (stats_call,) = [a for a in self.docker.daemon_calls() if a[2] == "stats"][-1:]
        self.assertIn("--no-trunc", stats_call)

    def test_multiline_inspect_is_not_attributed(self) -> None:
        host = self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "app")])
        line = f"{FULL_ID_A}\t/app\t2026-01-01T00:00:00Z\trunning\timg\n"
        self.docker.overrides[("--host", host, "inspect")] = CommandOutcome(
            ok=True, status=0, stdout=line * 2, stderr=""
        )
        records, _, _, _ = self._cycle(self._collector())
        self.assertFalse([r for r in records if r["kind"] == "docker_snapshot"])

    def test_listing_of_only_malformed_rows_is_partial_not_empty(self) -> None:
        host = self.docker.add_daemon("local", "daemon-a", [])
        self.docker.overrides[("--host", host, "ps")] = CommandOutcome(
            ok=True, status=0, stdout="not-an-id\tfoo\trunning\n", stderr=""
        )
        records, _, state, _ = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.OK)
        self.assertTrue(records[0]["coverage"]["partialDockerSnapshot"])

    def test_no_containers(self) -> None:
        self.docker.add_daemon("local", "daemon-a", [])
        records, _, state, _ = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.NO_CONTAINERS)
        self.assertEqual(records[0]["coverage"]["reason"], "no containers listed")

    def test_missing_inspect_partial_response(self) -> None:
        host = self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "foo")])
        self.docker.overrides[("--host", host, "inspect")] = CommandOutcome(
            ok=False, status=1, stdout="", stderr="denied"
        )
        records, _, state, _ = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.OK)
        self.assertTrue(any(r.get("coverage", {}).get("partialDockerSnapshot") for r in records))

    def test_duplicate_names_flagged(self) -> None:
        self.docker.add_daemon(
            "local", "daemon-a", [FakeContainer(FULL_ID_A, "same"), FakeContainer(FULL_ID_B, "same")]
        )
        records, _, _, _ = self._cycle(self._collector())
        snapshots = [r for r in records if r["kind"] == "docker_snapshot"]
        self.assertEqual(len(snapshots), 2)
        self.assertTrue(all(s["docker"]["duplicateName"] for s in snapshots))

    def test_restart_detection_and_daemon_identities_never_share_state(self) -> None:
        """REC-10, REC-40: Proof 5: each daemon has its own scope and its own prior start times."""
        container_a = FakeContainer(FULL_ID_A, "app", started_at="2026-01-01T00:00:00Z")
        host_a = self.docker.add_daemon("local", "daemon-a", [container_a])
        host_b = self.docker.local_socket("daemon-b")
        self.docker.daemon_ids[host_b] = "daemon-b"
        self.docker.containers[host_b] = [
            FakeContainer(FULL_ID_A, "app", started_at="2026-06-01T00:00:00Z")
        ]
        collector = self._collector()

        def snapshot() -> dict[str, Any]:
            records, _, _, _ = self._cycle(collector)
            return next(r for r in records if r["kind"] == "docker_snapshot")

        on_a = snapshot()
        self.docker.contexts["local"] = host_b
        on_b = snapshot()
        self.docker.contexts["local"] = host_a
        back_on_a = snapshot()
        container_a.started_at = "2026-02-01T00:00:00Z"
        restarted_on_a = snapshot()

        scope = lambda daemon: build_scope_id(INSTALLATION_ID, BOOT_ID, f"docker:local:{daemon}")  # noqa: E731
        self.assertEqual(
            [s["scopeId"] for s in (on_a, on_b, back_on_a, restarted_on_a)],
            [scope("daemon-a"), scope("daemon-b"), scope("daemon-a"), scope("daemon-a")],
        )
        self.assertEqual(
            [s["docker"]["staleIdentity"] for s in (on_a, on_b, back_on_a, restarted_on_a)],
            [False, False, False, True],
        )


class DaemonReplacementTest(_FakeDockerTest):
    """H02: a cycle is accepted only if the same socket still reaches the same daemon at its end."""

    def _replaced_cycle(self, collector: DockerSnapshotCollector, after: str, swap) -> list:
        """One cycle in which `swap` runs just before the first daemon command `after`."""
        done = []

        def hook(args: list[str]) -> None:
            if args[2:3] == [after] and not done:
                done.append(True)
                swap()

        self.docker.before = hook
        records, _, state, _ = self._cycle(collector)
        self.docker.before = None
        self.assertEqual(done, [True])
        self.assertEqual(state, DockerAccessState(records[0]["coverage"]["dockerAccessState"]))
        return records

    def _assert_discarded(self, records: list, reason: str) -> None:
        self.assertEqual([r["kind"] for r in records], ["coverage"])
        self.assertEqual(records[0]["coverage"]["reason"], reason)
        unverified = build_scope_id(INSTALLATION_ID, BOOT_ID, "docker:local")
        self.assertEqual(records[0]["scopeId"], unverified)

    def test_daemon_swapped_behind_the_same_socket_contaminates_nothing(self) -> None:
        """REC-41."""
        container = FakeContainer(FULL_ID_A, "app", started_at="2026-01-01T00:00:00Z")
        host = self.docker.add_daemon("local", "daemon-a", [container])
        collector = self._collector()
        self._cycle(collector)  # daemon-a's start time for FULL_ID_A is now known

        impostor = FakeContainer(FULL_ID_A, "app", started_at="2026-09-09T00:00:00Z")

        def swap() -> None:  # same socket address, overlapping container ID
            self.docker.daemon_ids[host] = "daemon-b"
            self.docker.containers[host] = [impostor]

        records = self._replaced_cycle(collector, "ps", swap)
        self._assert_discarded(records, "docker daemon identity changed during cycle")
        self.assertEqual(records[0]["coverage"]["dockerAccessState"], "stale")

        self.docker.daemon_ids[host] = "daemon-a"
        self.docker.containers[host] = [container]
        records, _, _, _ = self._cycle(collector)
        (snapshot,) = [r for r in records if r["kind"] == "docker_snapshot"]
        self.assertFalse(snapshot["docker"]["staleIdentity"])  # no impostor start time stored

    def test_socket_replaced_or_removed_during_the_cycle_is_discarded(self) -> None:
        """REC-41."""
        host = self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "app")])
        path = Path(host.removeprefix("unix://"))
        for swap in (lambda: self.docker.replace_socket(host), path.unlink):
            with self.subTest(swap):
                records = self._replaced_cycle(self._collector(), "stats", swap)
                self._assert_discarded(records, "docker socket replaced during cycle")

    def test_failed_confirmation_discards_the_cycle(self) -> None:
        """REC-41."""
        host = self.docker.add_daemon("local", "daemon-a", [FakeContainer(FULL_ID_A, "app")])

        def refuse_info() -> None:
            self.docker.overrides[("--host", host, "info")] = CommandOutcome(
                ok=False, status=1, stdout="", stderr="permission denied"
            )

        records = self._replaced_cycle(self._collector(), "stats", refuse_info)
        self._assert_discarded(records, "docker info denied")

    def test_empty_listing_is_accepted_only_from_the_same_daemon(self) -> None:
        """REC-41."""
        host = self.docker.add_daemon("local", "daemon-a", [])
        records = self._replaced_cycle(
            self._collector(), "ps", lambda: self.docker.daemon_ids.__setitem__(host, "daemon-b")
        )
        self._assert_discarded(records, "docker daemon identity changed during cycle")
        self.docker.daemon_ids[host] = "daemon-a"
        records, _, state, _ = self._cycle(self._collector())
        self.assertEqual(state, DockerAccessState.NO_CONTAINERS)


class KindInventoryTest(_FakeDockerTest):
    """Proof 6: the exact release node set on the verified endpoint, nothing else."""

    def setUp(self) -> None:
        super().setUp()
        self.kubeconfig = Path(tempfile.mkdtemp(prefix="offscreen-kind-")) / "kubeconfig"
        self.addCleanup(shutil.rmtree, self.kubeconfig.parent, True)
        self.kubeconfig.write_text("{}", encoding="utf-8")
        self.docker.other = _kubeconfig_runner(self.kubeconfig)
        self.config = RuntimeConfig(
            docker_context="local",
            kubeconfig_path=str(self.kubeconfig),
            kube_context="kind-offscreen-release",
            installation_id=INSTALLATION_ID,
            boot_id=BOOT_ID,
        )

    def _verify(self, *nodes: FakeContainer) -> dict[str, Any]:
        self.docker.add_daemon("local", "daemon-a", list(nodes))
        return verify_local_runtime(self.config, self.docker)

    def test_exact_release_inventory_is_verified_with_ids(self) -> None:
        """REC-42."""
        report = self._verify(
            kind_node(CONTROL_PLANE, "c" * 64), kind_node(WORKER, "d" * 64),
            FakeContainer(FULL_ID_A, "unrelated"),
        )
        self.assertEqual(report["gaps"], [])
        self.assertTrue(report["kubeProbesPermitted"])
        self.assertEqual(
            report["kind"],
            KindInventory(
                daemon_id="daemon-a",
                nodes=(KindNode(CONTROL_PLANE, "c" * 64), KindNode(WORKER, "d" * 64)),
            ),
        )
        self.assertFalse([args for args in self.docker.calls if args and args[0] == "kind"])

    def test_inventory_violations_refuse_nested_probes(self) -> None:
        """REC-42."""
        cp, wk = "c" * 64, "d" * 64
        cases = {
            "foreign cluster label": [kind_node(CONTROL_PLANE, cp), kind_node(WORKER, wk, cluster="other")],
            "wrong role": [kind_node(CONTROL_PLANE, cp), kind_node(WORKER, wk, role="control-plane")],
            "extra node": [
                kind_node(CONTROL_PLANE, cp), kind_node(WORKER, wk),
                kind_node(f"{RELEASE_CLUSTER}-worker2", "e" * 64),
            ],
            "missing node": [kind_node(CONTROL_PLANE, cp)],
            "foreign name": [kind_node(CONTROL_PLANE, cp), kind_node("intruder", wk, role="worker")],
            "duplicate name": [kind_node(CONTROL_PLANE, cp), kind_node(CONTROL_PLANE, wk)],
            "stopped node": [kind_node(CONTROL_PLANE, cp), kind_node(WORKER, wk, running=False)],
            "api on all interfaces": [
                kind_node(CONTROL_PLANE, cp, api_binding=[{"HostIp": "0.0.0.0", "HostPort": "6443"}]),
                kind_node(WORKER, wk),
            ],
            "api on another port": [
                kind_node(CONTROL_PLANE, cp, api_binding=[{"HostIp": "127.0.0.1", "HostPort": "6444"}]),
                kind_node(WORKER, wk),
            ],
            "api unpublished": [kind_node(CONTROL_PLANE, cp, api_binding=None), kind_node(WORKER, wk)],
            "api on the worker": [kind_node(CONTROL_PLANE, cp), kind_node(WORKER, wk, api_binding=RELEASE_API_BINDING)],
        }
        for label, nodes in cases.items():
            with self.subTest(label):
                report = self._verify(*nodes)
                self.assertFalse(report["kubeProbesPermitted"])
                self.assertIsNone(report["kind"])
                self.assertEqual(len(report["gaps"]), 1)

    def test_malformed_duplicate_or_mismatched_ids_refuse(self) -> None:
        """REC-42."""
        cp, wk = "c" * 64, "d" * 64
        listings = {
            "short id": f"{cp[:12]}\n{wk}\n",
            "duplicate id": f"{cp}\n{cp}\n",
        }
        for label, listing in listings.items():
            with self.subTest(label):
                host = self.docker.add_daemon("local", "daemon-a", [kind_node(CONTROL_PLANE, cp), kind_node(WORKER, wk)])
                self.docker.overrides = {
                    ("--host", host, "ps"): CommandOutcome(ok=True, status=0, stdout=listing, stderr="")
                }
                report = verify_local_runtime(self.config, self.docker)
                self.assertIsNone(report["kind"])
        host = self.docker.add_daemon("local", "daemon-a", [kind_node(CONTROL_PLANE, cp), kind_node(WORKER, wk)])
        line = lambda cid, name, role, binding: f"{cid}\t/{name}\t{RELEASE_CLUSTER}\t{role}\ttrue\t{binding}\n"  # noqa: E731
        self.docker.overrides = {
            ("--host", host, "inspect"): CommandOutcome(
                ok=True,
                status=0,
                stdout=line("e" * 64, CONTROL_PLANE, "control-plane", json.dumps(RELEASE_API_BINDING))
                + line(wk, WORKER, "worker", "null"),
                stderr="",
            )
        }
        self.assertIsNone(verify_local_runtime(self.config, self.docker)["kind"])

    def test_unresolved_endpoint_refuses_without_listing_nodes(self) -> None:
        """REC-42."""
        self.docker.contexts["local"] = "tcp://127.0.0.1:2375"
        report = verify_local_runtime(self.config, self.docker)
        self.assertFalse(report["kubeProbesPermitted"])
        self.assertEqual(report["gaps"], ["docker context endpoint is not a local unix socket"])
        self.assertEqual(self.docker.daemon_calls(), [])


class VerifyLocalRuntimeTest(unittest.TestCase):
    def test_context_mismatch_zero_kube_probes(self) -> None:
        """REC-42."""
        runner = RecordingRunner({})
        config = _release_config(Path("/tmp/unused-kubeconfig"), context="kind-foreign-context")
        report = verify_local_runtime(config, runner)
        self.assertFalse(report["kubeProbesPermitted"])
        self.assertIn("allowlist", report["gaps"][0])
        self.assertEqual(runner.calls, [])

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
        """REC-51."""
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
        """REC-50."""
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
        """REC-69."""
        self._flood("sys.stdout")

    def test_stderr_flood_overflows_and_is_killed(self) -> None:
        """REC-69."""
        self._flood("sys.stderr")

    def test_combined_streams_share_one_budget(self) -> None:
        """REC-69."""
        self._flood("sys.stdout, sys.stderr", budget=700)  # 512 + 512 > 700, each alone < 700

    def test_exact_budget_is_complete_and_one_more_byte_overflows(self) -> None:
        """REC-69."""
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
        """REC-52, REC-68."""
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
        """REC-52."""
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
        """REC-68."""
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
        """REC-53."""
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
        """REC-51."""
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
        """REC-52."""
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
        """REC-68."""
        code = self._record_pid() + "import os, time; os.close(1); os.close(2); time.sleep(60)\n"
        started = time.monotonic()
        outcome = run_bounded_command(_python(code), timeout_s=0.5)
        self.assertLess(time.monotonic() - started, 2.5)
        self.assertTrue(outcome.timed_out)
        self.assertTrue(_terminated(self._pids()[0]))

    def test_output_readiness_seen_after_the_deadline_is_a_timeout(self) -> None:
        """REC-68."""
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
        """REC-68."""
        real_waitid = os.waitid

        def late_waitid(*args):
            time.sleep(0.6)  # the child already exited 0; we observe it after the deadline
            return real_waitid(*args)

        with unittest.mock.patch.object(runtime.os, "waitid", late_waitid):
            outcome = run_bounded_command(_python("print('complete')"), timeout_s=0.3)
        self.assertTrue(outcome.timed_out)
        self.assertEqual(outcome.stdout, "")

    def test_failed_group_signal_still_closes_pipes_and_fences(self) -> None:
        """REC-53."""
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
        """REC-53."""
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