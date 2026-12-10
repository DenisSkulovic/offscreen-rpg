"""Verified local Docker endpoint, Kind node inventory and bounded Docker snapshots (INF45 T01)."""

from __future__ import annotations

import json
import os
import re
import selectors
import signal
import stat
import subprocess
import time
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Any, Mapping, Optional, Protocol

from records import SCHEMA_VERSION, InjectableClock, build_scope_id

LOOPBACK_API_ADDRESS = "127.0.0.1"
RELEASE_API_PORT = 6443
KIND_CLUSTER_LABEL = "io.x-k8s.kind.cluster"
KIND_ROLE_LABEL = "io.x-k8s.kind.role"

RELEASE_KUBE_CONTEXT = "kind-offscreen-release"
ALLOWED_KUBE_CONTEXTS = frozenset({RELEASE_KUBE_CONTEXT})

COMMAND_TIMEOUT_S = 2.5
STATS_COMMAND_TIMEOUT_S = 2.0
MAX_COMMAND_OUTPUT_BYTES = 4 * 1024 * 1024  # stdout and stderr together, per command
OUTPUT_READ_CHUNK_BYTES = 64 * 1024
REAP_AFTER_KILL_TIMEOUT_S = 1.0
EXIT_POLL_INTERVAL_S = 0.01  # wait for the command's exit after its pipes close
DOCKER_SNAPSHOT_INTERVAL_S = 5.0

# Ambient settings that could select another Docker target; removed from every runtime command.
DOCKER_CONNECTION_ENV = frozenset(
    {"DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"}
)
DOCKER_CONTEXT_HOST_FORMAT = "{{json .Endpoints.docker.Host}}"
DOCKER_DAEMON_ID_FORMAT = "{{json .ID}}"
DOCKER_PS_FORMAT = "{{.ID}}\t{{.Names}}\t{{.State}}"
DOCKER_INSPECT_FORMAT = (
    "{{.Id}}\t{{.Name}}\t{{.State.StartedAt}}\t{{.State.Status}}\t{{.Config.Image}}"
)
DOCKER_STATS_FORMAT = "{{json .}}"
KIND_NODE_INSPECT_FORMAT = (
    f'{{{{.Id}}}}\t{{{{.Name}}}}\t{{{{index .Config.Labels "{KIND_CLUSTER_LABEL}"}}}}'
    f'\t{{{{index .Config.Labels "{KIND_ROLE_LABEL}"}}}}\t{{{{.State.Running}}}}'
    f'\t{{{{json (index .NetworkSettings.Ports "{RELEASE_API_PORT}/tcp")}}}}'
)

FORBIDDEN_PERSISTENCE_KEYS = frozenset(
    {
        "Env",
        "env",
        "Labels",
        "labels",
        "Mounts",
        "Config",
        "NetworkSettings",
        "HostConfig",
        "cmdline",
        "Cmd",
        "cmd",
    }
)

_BYTE_UNIT_RE = re.compile(
    r"^(-?\d+(?:\.\d+)?)\s*([KMGTPEkmgtpe]?i?B?|B)?$"
)
_DOCKER_ID_RE = re.compile(r"^[a-f0-9]{64}$")
_DOCKER_CONTEXT_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.+-]*$")
_DOCKER_DAEMON_ID_RE = re.compile(r"^[A-Za-z0-9:_.-]{1,128}$")


class DockerAccessState(str, Enum):
    OK = "ok"
    DAEMON_ABSENT = "daemon_absent"
    TIMEOUT = "timeout"
    DENIED = "denied"
    NO_CONTAINERS = "no_containers"
    STALE = "stale"
    UNREADABLE = "unreadable"


class KubeProbeState(str, Enum):
    VERIFIED = "verified"
    SKIPPED = "skipped"
    GAP = "gap"


@dataclass(frozen=True)
class KindProfile:
    profile_id: str
    cluster_name: str
    context_name: str
    node_roles: tuple[str, ...]
    node_count: int

    def expected_node_names(self) -> tuple[str, ...]:
        return tuple(f"{self.cluster_name}-{role}" for role in self.node_roles)

    def kubeconfig_cluster_name(self) -> str:
        return f"kind-{self.cluster_name}"


KIND_PROFILE_BY_CONTEXT: dict[str, KindProfile] = {
    RELEASE_KUBE_CONTEXT: KindProfile(
        profile_id="release",
        cluster_name="offscreen-release",
        context_name=RELEASE_KUBE_CONTEXT,
        node_roles=("control-plane", "worker"),
        node_count=2,
    ),
}


@dataclass(frozen=True)
class DockerEndpoint:
    """A verified local daemon: the socket every command of a cycle names, and its identity."""

    host: str
    daemon_id: str
    # The socket file's (device, inode, ctime ns) when the daemon identity was read. The ctime
    # tells a new socket from the old one when the filesystem reuses the inode number at once.
    socket_id: tuple[int, int, int]

    def args(self, *args: str) -> list[str]:
        return ["--host", self.host, *args]


@dataclass(frozen=True)
class KindNode:
    """A release node container: its Kubernetes node name, and the ID that identifies it."""

    name: str
    container_id: str


@dataclass(frozen=True)
class KindInventory:
    """The release node containers as verified on one local Docker daemon."""

    daemon_id: str
    nodes: tuple[KindNode, ...]


@dataclass(frozen=True)
class RuntimeConfig:
    """Configured Docker context and kubeconfig path; never an ambient CLI target."""

    docker_context: str
    kubeconfig_path: str
    kube_context: str
    installation_id: str
    boot_id: str = "unknown-boot"

    def profile(self) -> Optional[KindProfile]:
        return KIND_PROFILE_BY_CONTEXT.get(self.kube_context)


@dataclass(frozen=True)
class CommandOutcome:
    ok: bool
    status: Optional[int]
    stdout: str
    stderr: str
    timed_out: bool = False
    missing: bool = False
    output_truncated: bool = False

    def __post_init__(self) -> None:
        if self.ok and (
            self.status != 0 or self.timed_out or self.missing or self.output_truncated
        ):
            raise ValueError("only a complete command with exit status 0 can be ok")


class CommandRunner(Protocol):
    def __call__(
        self,
        command: str,
        args: list[str],
        *,
        timeout_s: float = COMMAND_TIMEOUT_S,
    ) -> CommandOutcome: ...


class CommandCleanupError(RuntimeError):
    """A command's termination was not confirmed; further runtime commands are refused."""


# The one local command whose termination was not confirmed, if any.
_unconfirmed_command: Optional[subprocess.Popen[bytes]] = None
# Set when a command's group could not be signalled: its descendants may still run, so no
# further runtime command starts in this process until an operator resolves it.
_group_signal_failed = False


def run_bounded_command(
    argv: list[str],
    *,
    timeout_s: float,
    stdin_bytes: Optional[bytes] = None,
    env: Optional[Mapping[str, str]] = None,
    max_output_bytes: int = MAX_COMMAND_OUTPUT_BYTES,
) -> CommandOutcome:
    """Run argv without a shell under one deadline and one combined output budget.

    The command runs in its own process session. From the moment it is spawned, every exit
    path sends SIGKILL to its process group, closes its pipes and reaps it within a short
    bound, or refuses later commands. Incomplete output is discarded, never returned.
    """
    global _unconfirmed_command
    if _group_signal_failed:
        raise CommandCleanupError("an earlier runtime command group could not be signalled")
    if _unconfirmed_command is not None:
        if _unconfirmed_command.poll() is None:
            raise CommandCleanupError("previous runtime command not confirmed terminated")
        _unconfirmed_command = None

    deadline = time.monotonic() + timeout_s
    try:
        proc = subprocess.Popen(
            argv,
            stdin=subprocess.DEVNULL if stdin_bytes is None else subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
            env=env,
        )
    except FileNotFoundError:
        return CommandOutcome(ok=False, status=None, stdout="", stderr="", missing=True)
    except OSError:
        return CommandOutcome(ok=False, status=None, stdout="", stderr="")

    result: object = None
    try:
        result = _collect_output(proc, deadline, stdin_bytes, max_output_bytes)
    except Exception:  # noqa: BLE001 - a contained local failure is failed evidence, not a crash
        result = None
    finally:
        _end_command(proc)

    if result is _TIMED_OUT or result is _OVERFLOW:
        return CommandOutcome(
            ok=False,
            status=None,
            stdout="",
            stderr="",
            timed_out=result is _TIMED_OUT,
            output_truncated=result is _OVERFLOW,
        )
    if not isinstance(result, tuple):
        return CommandOutcome(ok=False, status=None, stdout="", stderr="")
    stdout, stderr = (chunk.decode("utf-8", errors="replace") for chunk in result)
    return CommandOutcome(
        ok=proc.returncode == 0, status=proc.returncode, stdout=stdout, stderr=stderr
    )


_TIMED_OUT = object()
_OVERFLOW = object()


def _collect_output(
    proc: subprocess.Popen[bytes],
    deadline: float,
    stdin_bytes: Optional[bytes],
    max_output_bytes: int,
) -> object:
    """(stdout, stderr) once both reach EOF and the command exits, all before the deadline.

    Otherwise _TIMED_OUT or _OVERFLOW. The command is observed exiting but left unreaped, so
    its process group id stays owned until _end_command.
    """
    assert proc.stdout is not None and proc.stderr is not None
    output: dict[int, list[bytes]] = {proc.stdout.fileno(): [], proc.stderr.fileno(): []}
    retained = 0
    with selectors.DefaultSelector() as selector:
        for fd in output:
            os.set_blocking(fd, False)
            selector.register(fd, selectors.EVENT_READ)
        pending = memoryview(stdin_bytes or b"")
        stdin_fd = proc.stdin.fileno() if proc.stdin is not None else None
        if stdin_fd is not None:
            if pending:
                os.set_blocking(stdin_fd, False)
                selector.register(stdin_fd, selectors.EVENT_WRITE)
            else:
                proc.stdin.close()
        while len(selector.get_map()) > 0:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return _TIMED_OUT
            events = selector.select(remaining)
            if time.monotonic() >= deadline:  # readiness seen after the deadline is not evidence
                return _TIMED_OUT
            for key, _ in events:
                fd = key.fd
                if fd == stdin_fd:
                    try:
                        pending = pending[os.write(fd, pending):]
                    except BlockingIOError:
                        continue
                    except BrokenPipeError:  # the command closed its input early
                        pending = pending[len(pending):]
                    if not pending:
                        selector.unregister(fd)
                        proc.stdin.close()
                    continue
                # One byte past the budget is enough to detect overflow.
                budget = max_output_bytes - retained + 1
                chunk = os.read(fd, min(OUTPUT_READ_CHUNK_BYTES, budget))
                if not chunk:
                    selector.unregister(fd)
                    continue
                retained += len(chunk)
                if retained > max_output_bytes:
                    return _OVERFLOW
                output[fd].append(chunk)

    flags = os.WEXITED | os.WNOHANG | os.WNOWAIT
    while os.waitid(os.P_PID, proc.pid, flags) is None:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return _TIMED_OUT
        time.sleep(min(EXIT_POLL_INTERVAL_S, remaining))
    if time.monotonic() >= deadline:  # an exit observed after the deadline is a timeout
        return _TIMED_OUT
    return tuple(b"".join(chunks) for chunks in output.values())


def _end_command(proc: subprocess.Popen[bytes]) -> None:
    """SIGKILL the command's group, close its pipes and reap it, or refuse later commands.

    The group is signalled only while the command is unreaped, so its id is still ours, and
    never again once it is reaped. A refused group signal refuses later commands for good.
    """
    global _unconfirmed_command, _group_signal_failed
    signal_error: Optional[OSError] = None
    try:
        if proc.returncode is None:
            os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass  # nothing is left in the group
    except OSError as error:
        signal_error = error
    finally:
        for pipe in (proc.stdin, proc.stdout, proc.stderr):
            if pipe is not None:
                try:
                    pipe.close()
                except OSError:
                    pass
    try:
        proc.wait(timeout=REAP_AFTER_KILL_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        _unconfirmed_command = proc
        if signal_error is None:
            raise CommandCleanupError("runtime command not reaped after SIGKILL") from None
    if signal_error is not None:
        _group_signal_failed = True
        raise CommandCleanupError("runtime command group could not be signalled") from signal_error


def runtime_command_environment() -> dict[str, str]:
    """The operator's environment without settings that could select another Docker target."""
    return {key: value for key, value in os.environ.items() if key not in DOCKER_CONNECTION_ENV}


def default_command_runner(
    command: str,
    args: list[str],
    *,
    timeout_s: float = COMMAND_TIMEOUT_S,
) -> CommandOutcome:
    return run_bounded_command(
        [command, *args], timeout_s=timeout_s, env=runtime_command_environment()
    )


def parse_byte_quantity(text: str) -> Optional[int]:
    """Parse Docker-style byte quantities with SI (kB, MB) or IEC (KiB, MiB) units."""
    stripped = text.strip()
    if not stripped or stripped == "--":
        return None
    match = _BYTE_UNIT_RE.match(stripped)
    if not match:
        return None
    number_text, unit = match.group(1), match.group(2) or "B"
    try:
        value = float(number_text)
    except ValueError:
        return None

    unit_norm = unit
    if unit_norm == "B":
        multiplier = 1.0
    elif unit_norm.endswith("iB"):
        base = 1024.0
        order = {"KiB": 1, "MiB": 2, "GiB": 3, "TiB": 4, "PiB": 5, "EiB": 6}
        power = order.get(unit_norm)
        if power is None:
            return None
        multiplier = base**power
    elif unit_norm.endswith("B") and len(unit_norm) >= 2:
        base = 1000.0
        order = {"kB": 1, "KB": 1, "MB": 2, "GB": 3, "TB": 4, "PB": 5, "EB": 6}
        power = order.get(unit_norm)
        if power is None:
            return None
        multiplier = base**power
    else:
        return None

    return int(value * multiplier)


def parse_docker_mem_usage_pair(
    mem_usage: str,
) -> tuple[Optional[int], Optional[int]]:
    """Parse stats MemUsage 'used / limit' into byte counts."""
    parts = [part.strip() for part in mem_usage.split("/", 1)]
    if len(parts) != 2:
        return None, None
    return parse_byte_quantity(parts[0]), parse_byte_quantity(parts[1])


def parse_docker_stats_json(
    payload: Mapping[str, Any],
) -> dict[str, Any]:
    """
    Extract allowlisted memory metrics; separate cache-subtracted working set when cache is known.
    """
    mem_usage = str(payload.get("MemUsage", ""))
    used_bytes, limit_bytes = parse_docker_mem_usage_pair(mem_usage)
    cache_bytes: Optional[int] = None
    for cache_key in ("Cache", "MemCache", "cache"):
        if cache_key in payload:
            parsed = parse_byte_quantity(str(payload[cache_key]))
            if parsed is not None:
                cache_bytes = parsed
                break

    working_set_bytes: Optional[int] = None
    if used_bytes is not None and cache_bytes is not None:
        working_set_bytes = max(0, used_bytes - cache_bytes)

    return {
        "memUsageUsedBytes": used_bytes,
        "memUsageLimitBytes": limit_bytes,
        "memCacheBytes": cache_bytes,
        "memWorkingSetBytes": working_set_bytes,
        "cpuPercent": str(payload.get("CPUPerc", "")).strip() or None,
        "pids": int(payload["PIDs"]) if str(payload.get("PIDs", "")).isdigit() else None,
    }


def _assert_no_forbidden_keys(value: Any, *, path: str = "") -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            if key in FORBIDDEN_PERSISTENCE_KEYS:
                raise ValueError(f"forbidden persistence key {key}")
            _assert_no_forbidden_keys(child, path=f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _assert_no_forbidden_keys(child, path=f"{path}[{index}]")


def read_kubeconfig_minified(
    config: RuntimeConfig,
    run: CommandRunner,
) -> tuple[Optional[dict[str, Any]], str]:
    kubeconfig = str(Path(config.kubeconfig_path).resolve())
    outcome = run(
        "kubectl",
        [
            "--kubeconfig",
            kubeconfig,
            "--context",
            config.kube_context,
            "config",
            "view",
            "--minify",
            "-o",
            "json",
        ],
    )
    if outcome.missing:
        return None, "kubectl missing"
    if outcome.timed_out:
        return None, "kubectl config view timed out"
    if outcome.output_truncated or not outcome.ok:
        return None, "kubectl config view unreadable"
    try:
        body = json.loads(outcome.stdout)
    except json.JSONDecodeError:
        return None, "kubectl config view malformed"
    if not isinstance(body, dict):
        return None, "kubectl config view malformed"
    return body, ""


def verify_kubeconfig_identity(
    config: RuntimeConfig,
    run: CommandRunner,
) -> tuple[bool, Optional[int], str]:
    """
    Verify named context/cluster and loopback API port before any cluster probes.
    Returns (verified, port, gap_reason).
    """
    profile = config.profile()
    if profile is None:
        return False, None, "kube context not in allowlist"

    if config.kube_context not in ALLOWED_KUBE_CONTEXTS:
        return False, None, "kube context not in allowlist"

    kubeconfig_path = Path(config.kubeconfig_path)
    if not kubeconfig_path.is_file():
        return False, None, "kubeconfig path unreadable"

    body, gap = read_kubeconfig_minified(config, run)
    if body is None:
        return False, None, gap

    contexts = body.get("contexts")
    if not isinstance(contexts, list) or len(contexts) != 1:
        return False, None, "kubeconfig minify must select exactly one context"

    selected = contexts[0].get("context") if isinstance(contexts[0], dict) else None
    if not isinstance(selected, dict):
        return False, None, "kubeconfig selected context malformed"

    context_name = selected.get("name") or contexts[0].get("name")
    if context_name != config.kube_context:
        return False, None, "kubeconfig context mismatch"

    cluster_ref = selected.get("cluster")
    expected_cluster = profile.kubeconfig_cluster_name()
    if cluster_ref != expected_cluster:
        return False, None, "kubeconfig cluster reference mismatch"

    clusters = body.get("clusters")
    if not isinstance(clusters, list):
        return False, None, "kubeconfig clusters missing"

    cluster_entry = next(
        (entry for entry in clusters if isinstance(entry, dict) and entry.get("name") == cluster_ref),
        None,
    )
    if cluster_entry is None:
        return False, None, "kubeconfig cluster entry missing"

    server = cluster_entry.get("cluster", {}).get("server")
    if not isinstance(server, str):
        return False, None, "kubeconfig cluster server missing"

    match = re.match(r"^https://([^:]+):(\d+)$", server)
    if not match:
        return False, None, "kubeconfig server is not explicit loopback https"
    host, port_text = match.group(1), match.group(2)
    if host != LOOPBACK_API_ADDRESS:
        return False, None, "kubeconfig server must use loopback address"
    port = int(port_text)

    if port != RELEASE_API_PORT:
        return False, None, f"release profile requires loopback port {RELEASE_API_PORT}"

    current_name = body.get("current-context")
    if isinstance(current_name, str) and current_name and current_name != config.kube_context:
        return False, None, "kubeconfig current-context does not match pinned context"

    return True, port, ""


def _docker_failure(outcome: CommandOutcome, what: str) -> Optional[tuple[DockerAccessState, str]]:
    """The coverage classification of a failed Docker command, or None when it succeeded."""
    if outcome.missing:
        return DockerAccessState.DAEMON_ABSENT, "docker CLI missing"
    if outcome.timed_out:
        return DockerAccessState.TIMEOUT, f"{what} timed out"
    if outcome.output_truncated:
        return DockerAccessState.UNREADABLE, f"{what} output truncated"
    if outcome.ok:
        return None
    stderr = outcome.stderr.lower()
    if "permission denied" in stderr:
        return DockerAccessState.DENIED, f"{what} denied"
    if "cannot connect to the docker daemon" in stderr:
        return DockerAccessState.DAEMON_ABSENT, "docker daemon absent"
    return DockerAccessState.UNREADABLE, f"{what} failed"


def _json_string(stdout: str) -> Optional[str]:
    try:
        value = json.loads(stdout)
    except json.JSONDecodeError:
        return None
    return value if isinstance(value, str) else None


def _socket_id(host: str) -> Optional[tuple[int, int, int]]:
    """(device, inode, ctime) of the Unix socket a `unix://` endpoint names, or None."""
    try:
        st = os.stat(host.removeprefix("unix://"))
    except (OSError, ValueError):
        return None
    return (st.st_dev, st.st_ino, st.st_ctime_ns) if stat.S_ISSOCK(st.st_mode) else None


def _read_daemon_id(
    host: str, run: CommandRunner
) -> tuple[Optional[str], DockerAccessState, str]:
    info = run("docker", ["--host", host, "info", "--format", DOCKER_DAEMON_ID_FORMAT])
    failure = _docker_failure(info, "docker info")
    if failure:
        return None, *failure
    daemon_id = _json_string(info.stdout)
    if daemon_id is None or not _DOCKER_DAEMON_ID_RE.match(daemon_id):
        return None, DockerAccessState.UNREADABLE, "docker daemon identity invalid"
    return daemon_id, DockerAccessState.OK, ""


def resolve_docker_endpoint(
    context: str,
    run: CommandRunner,
) -> tuple[Optional[DockerEndpoint], DockerAccessState, str]:
    """Resolve the context to a local Unix socket and read that daemon's identity, or refuse."""
    if not _DOCKER_CONTEXT_NAME_RE.match(context):
        return None, DockerAccessState.UNREADABLE, "docker context name invalid"
    inspected = run("docker", ["context", "inspect", context, "--format", DOCKER_CONTEXT_HOST_FORMAT])
    failure = _docker_failure(inspected, "docker context inspect")
    if failure:
        return None, *failure
    host = _json_string(inspected.stdout)
    if host is None:
        return None, DockerAccessState.UNREADABLE, "docker context endpoint malformed"
    path = host.removeprefix("unix://")
    # isprintable() refuses NUL, other control characters and lone surrogates: no filesystem path.
    if (
        path == host
        or not path.isprintable()
        or not path.startswith("/")
        or os.path.normpath(path) != path
    ):
        return None, DockerAccessState.UNREADABLE, "docker context endpoint is not a local unix socket"
    socket_id = _socket_id(host)
    if socket_id is None:
        return None, DockerAccessState.DAEMON_ABSENT, "docker socket missing"
    daemon_id, state, reason = _read_daemon_id(host, run)
    if daemon_id is None:
        return None, state, reason
    return DockerEndpoint(host=host, daemon_id=daemon_id, socket_id=socket_id), DockerAccessState.OK, ""


def confirm_docker_endpoint(
    endpoint: DockerEndpoint, run: CommandRunner
) -> tuple[DockerAccessState, str]:
    """Check again, on the same explicit endpoint, that neither the daemon nor its socket changed.

    Separate CLI connections: this detects an observable replacement, not every swap in between.
    """
    daemon_id, state, reason = _read_daemon_id(endpoint.host, run)
    if daemon_id is None:
        return state, reason
    if daemon_id != endpoint.daemon_id:
        return DockerAccessState.STALE, "docker daemon identity changed during cycle"
    if _socket_id(endpoint.host) != endpoint.socket_id:
        return DockerAccessState.STALE, "docker socket replaced during cycle"
    return DockerAccessState.OK, ""


def discover_kind_nodes(
    profile: KindProfile,
    endpoint: DockerEndpoint,
    run: CommandRunner,
) -> tuple[Optional[KindInventory], str]:
    """Read the profile's node containers on the verified endpoint; exactly the expected set."""
    listed = run(
        "docker",
        endpoint.args(
            "ps",
            "--all",
            "--no-trunc",
            "--filter",
            f"label={KIND_CLUSTER_LABEL}={profile.cluster_name}",
            "--format",
            "{{.ID}}",
        ),
    )
    failure = _docker_failure(listed, "kind node listing")
    if failure:
        return None, failure[1]
    ids = listed.stdout.split()
    if len(ids) != profile.node_count:
        return None, "kind node count mismatch"
    if not all(_DOCKER_ID_RE.match(container_id) for container_id in ids):
        return None, "kind node id malformed"
    if len(set(ids)) != len(ids):
        return None, "duplicate kind node id"

    inspected = run("docker", endpoint.args("inspect", "--format", KIND_NODE_INSPECT_FORMAT, *ids))
    failure = _docker_failure(inspected, "kind node inspect")
    if failure:
        return None, failure[1]
    lines = inspected.stdout.splitlines()
    if len(lines) != len(ids):
        return None, "kind node inspect incomplete"

    expected_names = profile.expected_node_names()
    nodes: dict[str, KindNode] = {}
    for container_id, line in zip(ids, lines):
        parts = line.split("\t")
        if len(parts) != 6:
            return None, "kind node inspect malformed"
        inspected_id, name, cluster, role, running, api_binding = parts
        name = name.removeprefix("/")
        if inspected_id != container_id:
            return None, "kind node inspect identity mismatch"
        if name not in expected_names or name in nodes:
            return None, "foreign or duplicate kind node"
        if cluster != profile.cluster_name:
            return None, "kind node has foreign cluster label"
        if name != f"{profile.cluster_name}-{role}":
            return None, "kind node role mismatch"
        if running != "true":
            return None, "kind node not running"
        try:
            binding = json.loads(api_binding)
        except json.JSONDecodeError:
            return None, "kind node inspect malformed"
        expected_binding = (
            [{"HostIp": LOOPBACK_API_ADDRESS, "HostPort": str(RELEASE_API_PORT)}]
            if role == "control-plane"
            else None
        )
        if binding != expected_binding:
            return None, "kind node api binding mismatch"
        nodes[name] = KindNode(name=name, container_id=container_id)
    if set(nodes) != set(expected_names):
        return None, "kind node set mismatch"
    return KindInventory(
        daemon_id=endpoint.daemon_id,
        nodes=tuple(nodes[name] for name in expected_names),
    ), ""


@dataclass
class DockerSnapshotCollector:
    """5s Docker snapshots from the configured context's verified local daemon."""

    config: RuntimeConfig
    run: CommandRunner = default_command_runner
    # Last start time per (daemon identity, full container ID), for restart detection.
    _started_at: dict[tuple[str, str], str] = field(default_factory=dict, init=False)

    def collect_snapshots(
        self,
        *,
        clock: InjectableClock,
        collector_session: str,
        sequence_start: int,
        kube_verified: bool,
    ) -> tuple[list[dict[str, Any]], int, DockerAccessState, KubeProbeState]:
        context = self.config.docker_context
        kube_gap_state = KubeProbeState.GAP if kube_verified else KubeProbeState.SKIPPED

        def refused(scope_id: str, state: DockerAccessState, reason: str):
            coverage = _coverage_record(
                clock=clock,
                scope_id=scope_id,
                collector_session=collector_session,
                sequence=sequence_start + 1,
                reason=reason,
                docker_state=state,
                kube_state=kube_gap_state,
            )
            return [coverage], sequence_start + 1, state, kube_gap_state

        endpoint, state, reason = resolve_docker_endpoint(context, self.run)
        if endpoint is None:
            return refused(self._scope_id(None), state, reason)
        scope_id = self._scope_id(endpoint)

        ps_outcome = self.run(
            "docker", endpoint.args("ps", "--no-trunc", "--format", DOCKER_PS_FORMAT)
        )
        failure = _docker_failure(ps_outcome, "docker ps")
        if failure:
            return refused(scope_id, *failure)

        rows, malformed_rows = _parse_ps_rows(ps_outcome.stdout)
        if not rows and not malformed_rows:
            confirmed, reason = confirm_docker_endpoint(endpoint, self.run)
            if confirmed is not DockerAccessState.OK:
                return refused(self._scope_id(None), confirmed, reason)
            empty = _docker_coverage_empty(
                clock=clock,
                scope_id=scope_id,
                collector_session=collector_session,
                sequence=sequence_start + 1,
                config=self.config,
                kube_verified=kube_verified,
            )
            return [empty], sequence_start + 1, DockerAccessState.NO_CONTAINERS, (
                KubeProbeState.VERIFIED if kube_verified else KubeProbeState.SKIPPED
            )

        records: list[dict[str, Any]] = []
        sequence = sequence_start
        # Restart observations of this cycle, committed only once the endpoint is confirmed.
        observed_started_at: dict[tuple[str, str], str] = {}

        name_counts: dict[str, int] = {}
        for _, name, _ in rows:
            name_counts[name] = name_counts.get(name, 0) + 1
        partial = malformed_rows > 0

        for container_id, name, state in rows:
            inspect = _safe_inspect(self.run, endpoint, container_id)
            if inspect is None:
                partial = True
                continue
            started_at = inspect["startedAt"]
            key = (endpoint.daemon_id, container_id)
            prior = self._started_at.get(key)
            observed_started_at[key] = started_at
            stats_metrics = _fetch_stats(self.run, endpoint, container_id)
            if stats_metrics is None:
                partial = True

            sequence += 1
            record: dict[str, Any] = {
                "schemaVersion": SCHEMA_VERSION,
                "kind": "docker_snapshot",
                "collectorSession": collector_session,
                "source": "runtime.docker",
                "scopeId": scope_id,
                "observedAt": clock.observed_at_utc(),
                "monotonicNs": str(clock.mono_ns()),
                "sequence": sequence,
                "units": {
                    "memory": "bytes",
                    "cpuPercent": "percent-string",
                },
                "docker": {
                    "context": context,
                    "containerId": container_id,
                    "idResolved": True,
                    "name": name,
                    "duplicateName": name_counts[name] > 1,
                    "state": state,
                    "startedAt": started_at,
                    "imageRef": inspect["imageRef"],
                    "staleIdentity": prior is not None and prior != started_at,
                },
                "target": {
                    "kubeContext": self.config.kube_context,
                    "kubeProbesSkipped": not kube_verified,
                },
                "stats": stats_metrics,
            }
            if stats_metrics is None:
                record["coverage"] = {"statsUnreadable": True}

            _assert_no_forbidden_keys(record)
            records.append(record)

        if partial:
            sequence += 1
            records.append(
                {
                    "schemaVersion": SCHEMA_VERSION,
                    "kind": "coverage",
                    "collectorSession": collector_session,
                    "source": "runtime.docker",
                    "scopeId": scope_id,
                    "observedAt": clock.observed_at_utc(),
                    "monotonicNs": str(clock.mono_ns()),
                    "sequence": sequence,
                    "units": {"reason": "plain-text"},
                    "coverage": {
                        "partialDockerSnapshot": True,
                        "reason": "partial container response",
                    },
                }
            )

        confirmed, reason = confirm_docker_endpoint(endpoint, self.run)
        if confirmed is not DockerAccessState.OK:
            return refused(self._scope_id(None), confirmed, reason)
        self._started_at.update(observed_started_at)
        kube_state = KubeProbeState.VERIFIED if kube_verified else KubeProbeState.SKIPPED
        return records, sequence, DockerAccessState.OK, kube_state

    def _scope_id(self, endpoint: Optional[DockerEndpoint]) -> str:
        boundary = f"docker:{self.config.docker_context}"
        if endpoint is not None:
            boundary = f"{boundary}:{endpoint.daemon_id}"
        return build_scope_id(self.config.installation_id, self.config.boot_id, boundary)


def verify_local_runtime(
    config: RuntimeConfig,
    run: CommandRunner = default_command_runner,
) -> dict[str, Any]:
    """
    Verify kubeconfig identity and the Kind inventory on the local endpoint; record gaps without
    raising. Any refusal implies zero future kube probes.
    """
    profile = config.profile()
    gaps: list[str] = []
    api_port: Optional[int] = None
    kind: Optional[KindInventory] = None

    if profile is None or config.kube_context not in ALLOWED_KUBE_CONTEXTS:
        gaps.append("kube context not in allowlist")
    else:
        kube_verified, api_port, kube_gap = verify_kubeconfig_identity(config, run)
        if not kube_verified:
            gaps.append(kube_gap or "kubeconfig identity verification failed")
        else:
            endpoint, _, endpoint_gap = resolve_docker_endpoint(config.docker_context, run)
            if endpoint is None:
                gaps.append(endpoint_gap)
            else:
                kind, kind_gap = discover_kind_nodes(profile, endpoint, run)
                if kind is None:
                    gaps.append(kind_gap)

    return {
        "dockerContext": config.docker_context,
        "kubeContext": config.kube_context,
        "kubeconfigPath": str(Path(config.kubeconfig_path)),
        "kubeProbesPermitted": kind is not None,
        "apiServerPort": api_port,
        "kind": kind,
        "gaps": gaps,
    }


def _parse_ps_rows(text: str) -> tuple[list[tuple[str, str, str]], int]:
    """(full ID, name, state) rows, and how many rows lacked a full 64-hex ID or fields."""
    rows: list[tuple[str, str, str]] = []
    malformed = 0
    for line in text.splitlines():
        if not line.strip():
            continue
        parts = line.split("\t")
        if len(parts) != 3 or not _DOCKER_ID_RE.match(parts[0]):
            malformed += 1
            continue
        container_id, name, state = parts
        rows.append((container_id, name.strip(), state.strip()))
    return rows, malformed


def _safe_inspect(
    run: CommandRunner, endpoint: DockerEndpoint, container_id: str
) -> Optional[dict[str, str]]:
    """Allowlisted fields of exactly this container, or None."""
    outcome = run(
        "docker", endpoint.args("inspect", "--format", DOCKER_INSPECT_FORMAT, container_id)
    )
    if not outcome.ok:
        return None
    lines = outcome.stdout.splitlines()
    parts = lines[0].split("\t") if len(lines) == 1 else []
    if len(parts) != 5 or parts[0] != container_id:
        return None
    return {"startedAt": parts[2], "state": parts[3], "imageRef": parts[4]}


def _fetch_stats(
    run: CommandRunner, endpoint: DockerEndpoint, container_id: str
) -> Optional[dict[str, Any]]:
    """Memory metrics from a response that names exactly this container, or None."""
    outcome = run(
        "docker",
        endpoint.args(
            "stats", "--no-stream", "--no-trunc", "--format", DOCKER_STATS_FORMAT, container_id
        ),
        timeout_s=STATS_COMMAND_TIMEOUT_S,
    )
    if not outcome.ok:
        return None
    lines = outcome.stdout.splitlines()
    if len(lines) != 1:
        return None
    try:
        payload = json.loads(lines[0])
    except json.JSONDecodeError:
        return None
    if not isinstance(payload, dict) or payload.get("ID") != container_id:
        return None
    metrics = parse_docker_stats_json(payload)
    metrics["sourceTimestamp"] = None
    return metrics


def _coverage_record(
    *,
    clock: InjectableClock,
    scope_id: str,
    collector_session: str,
    sequence: int,
    reason: str,
    docker_state: DockerAccessState,
    kube_state: KubeProbeState,
) -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": "coverage",
        "collectorSession": collector_session,
        "source": "runtime.docker",
        "scopeId": scope_id,
        "observedAt": clock.observed_at_utc(),
        "monotonicNs": str(clock.mono_ns()),
        "sequence": sequence,
        "units": {"reason": "plain-text"},
        "coverage": {
            "dockerAccessState": docker_state.value,
            "kubeProbeState": kube_state.value,
            "reason": reason,
        },
    }


def _docker_coverage_empty(
    *,
    clock: InjectableClock,
    scope_id: str,
    collector_session: str,
    sequence: int,
    config: RuntimeConfig,
    kube_verified: bool,
) -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "kind": "coverage",
        "collectorSession": collector_session,
        "source": "runtime.docker",
        "scopeId": scope_id,
        "observedAt": clock.observed_at_utc(),
        "monotonicNs": str(clock.mono_ns()),
        "sequence": sequence,
        "units": {"reason": "plain-text"},
        "coverage": {
            "dockerAccessState": DockerAccessState.NO_CONTAINERS.value,
            "kubeProbeState": (
                KubeProbeState.VERIFIED.value
                if kube_verified
                else KubeProbeState.SKIPPED.value
            ),
            "reason": "no containers listed",
            "dockerContext": config.docker_context,
        },
    }

