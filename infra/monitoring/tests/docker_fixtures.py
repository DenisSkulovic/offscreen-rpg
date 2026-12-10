"""A stateful fake Docker CLI for runtime tests: contexts, real local sockets, daemons, containers.

Daemon commands only answer when they name a daemon's endpoint with `--host`. Like the real CLI,
`inspect`, `stats` and `exec` resolve a target by full ID, then by name, then by unique ID prefix,
so a test can show which container a command would really reach.
"""

from __future__ import annotations

import json
import shutil
import socket
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Optional

MONITORING_ROOT = Path(__file__).resolve().parents[1]
if str(MONITORING_ROOT) not in sys.path:
    sys.path.insert(0, str(MONITORING_ROOT))

from runtime import (  # noqa: E402
    DOCKER_INSPECT_FORMAT,
    KIND_CLUSTER_LABEL,
    KIND_NODE_INSPECT_FORMAT,
    CommandOutcome,
)

RELEASE_CLUSTER = "offscreen-release"
CONTROL_PLANE = f"{RELEASE_CLUSTER}-control-plane"
WORKER = f"{RELEASE_CLUSTER}-worker"
RELEASE_API_BINDING = [{"HostIp": "127.0.0.1", "HostPort": "6443"}]


@dataclass
class FakeContainer:
    container_id: str
    name: str
    running: bool = True
    started_at: str = "2026-01-01T00:00:00Z"
    image: str = "img:tag"
    cluster: Optional[str] = None
    role: Optional[str] = None
    api_binding: Any = None
    mem_usage: str = "10MiB / 1GiB"


def kind_node(name: str, container_id: str, **overrides: Any) -> FakeContainer:
    role = name.removeprefix(f"{RELEASE_CLUSTER}-")
    fields: dict[str, Any] = {
        "cluster": RELEASE_CLUSTER,
        "role": role,
        "api_binding": RELEASE_API_BINDING if role == "control-plane" else None,
        "image": "kindest/node:v1.37.0",
    }
    fields.update(overrides)
    return FakeContainer(container_id=container_id, name=name, **fields)


def _ok(stdout: str) -> CommandOutcome:
    return CommandOutcome(ok=True, status=0, stdout=stdout, stderr="")


def _fail(stderr: str) -> CommandOutcome:
    return CommandOutcome(ok=False, status=1, stdout="", stderr=stderr)


class FakeDocker:
    """`docker` for the injected runners; anything else goes to `other` (kubectl and so on)."""

    def __init__(self, other: Optional[Callable[..., CommandOutcome]] = None) -> None:
        self.other = other
        self._root = Path(tempfile.mkdtemp(prefix="osm-"))
        self._sockets: list[socket.socket] = []
        self.contexts: dict[str, str] = {}
        self.daemon_ids: dict[str, str] = {}
        self.containers: dict[str, list[FakeContainer]] = {}
        self.overrides: dict[tuple[str, ...], CommandOutcome] = {}
        self.calls: list[list[str]] = []
        self.exec_calls: list[tuple[list[str], str]] = []
        # Called with each docker argv before it is answered, to change state mid-cycle.
        self.before: Optional[Callable[[list[str]], None]] = None

    def close(self) -> None:
        for sock in self._sockets:
            sock.close()
        shutil.rmtree(self._root, ignore_errors=True)

    def local_socket(self, name: str) -> str:
        """A real listening Unix socket; returns its `unix://` endpoint."""
        path = self._root / f"{name}.sock"
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.bind(str(path))
        self._sockets.append(sock)
        return f"unix://{path}"

    def replace_socket(self, host: str) -> None:
        """Remove the socket at `host` and bind a new one at the same path: a new inode."""
        path = host.removeprefix("unix://")
        for sock in self._sockets:
            if sock.fileno() != -1 and sock.getsockname() == path:
                sock.close()
        Path(path).unlink(missing_ok=True)
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.bind(path)
        self._sockets.append(sock)

    def add_daemon(self, context: str, daemon_id: str, containers: list[FakeContainer]) -> str:
        host = self.local_socket(f"{context}-{len(self._sockets)}")
        self.contexts[context] = host
        self.daemon_ids[host] = daemon_id
        self.containers[host] = containers
        return host

    def add_release_daemon(self, context: str, daemon_id: str, *extra: FakeContainer) -> str:
        return self.add_daemon(
            context,
            daemon_id,
            [kind_node(CONTROL_PLANE, "c" * 64), kind_node(WORKER, "d" * 64), *extra],
        )

    def daemon_calls(self) -> list[list[str]]:
        return [args for args in self.calls if args[:1] == ["--host"]]

    def __call__(self, command: str, args: list[str], *, timeout_s: float = 2.5) -> CommandOutcome:
        if command != "docker":
            if self.other is None:
                return _fail("unmocked")
            return self.other(command, args, timeout_s=timeout_s)
        self.calls.append(list(args))
        if self.before is not None:
            self.before(list(args))
        for prefix, outcome in self.overrides.items():
            if tuple(args[: len(prefix)]) == prefix:
                return outcome
        if args[:2] == ["context", "inspect"]:
            host = self.contexts.get(args[2])
            if host is None:
                return _fail(f"context {args[2]!r} does not exist")
            return _ok(json.dumps(host) + "\n")
        if args[:1] != ["--host"] or args[1] not in self.daemon_ids:
            return _fail("Cannot connect to the Docker daemon. Is the docker daemon running?")
        return self._daemon(args[1], args[2:])

    def run_stdin(
        self, command: str, args: list[str], *, timeout_s: float, stdin_text: str
    ) -> CommandOutcome:
        """The bounded `docker exec -i NODE probe` cgroup runner."""
        self.exec_calls.append((list(args), stdin_text))
        self.calls.append(list(args))
        if args[:1] != ["--host"] or args[1] not in self.daemon_ids or args[2:4] != ["exec", "-i"]:
            return _fail("Cannot connect to the Docker daemon")
        if self._resolve(args[1], args[4]) is None:
            return _fail(f"Error response from daemon: No such container: {args[4]}")
        rows = [
            json.dumps(
                {
                    "containerId": container_id,
                    "state": "ok",
                    "cgroupPath": f"/kubepods/cri-containerd-{container_id}.scope",
                    "memory": {"current": 10, "peak": 50},
                    "processes": [],
                    "processTruncated": False,
                }
            )
            for container_id in stdin_text.split()
        ]
        return _ok("\n".join(rows) + "\n")

    def _resolve(self, host: str, ref: str) -> Optional[FakeContainer]:
        containers = self.containers[host]
        for match in (
            lambda c: c.container_id == ref,
            lambda c: c.name == ref,
            lambda c: c.container_id.startswith(ref),
        ):
            found = [c for c in containers if match(c)]
            if len(found) == 1:
                return found[0]
        return None

    def _daemon(self, host: str, rest: list[str]) -> CommandOutcome:
        verb = rest[0]
        if verb == "info":
            return _ok(json.dumps(self.daemon_ids[host]) + "\n")
        if verb == "ps":
            return self._ps(host, rest)
        if verb == "inspect":
            fmt, refs = rest[2], rest[3:]
            lines = []
            for ref in refs:
                found = self._resolve(host, ref)
                if found is None:
                    return _fail(f"Error: No such object: {ref}")
                lines.append(self._inspect_line(found, fmt))
            return _ok("".join(line + "\n" for line in lines))
        if verb == "stats":
            found = self._resolve(host, rest[-1])
            if found is None:
                return _fail(f"Error: No such container: {rest[-1]}")
            # Like `docker stats`: ID is the container's, truncated to 12 unless --no-trunc.
            full = "--no-trunc" in rest
            payload = {
                "ID": found.container_id if full else found.container_id[:12],
                "Container": rest[-1],
                "Name": found.name,
                "MemUsage": found.mem_usage,
                "CPUPerc": "1.5%",
                "PIDs": "3",
            }
            return _ok(json.dumps(payload) + "\n")
        return _fail(f"unmocked docker {verb}")

    def _ps(self, host: str, rest: list[str]) -> CommandOutcome:
        selected = [c for c in self.containers[host] if c.running or "--all" in rest]
        if "--filter" in rest:
            key, _, value = rest[rest.index("--filter") + 1].removeprefix("label=").partition("=")
            assert key == KIND_CLUSTER_LABEL, key
            selected = [c for c in selected if c.cluster == value]
        fmt = rest[rest.index("--format") + 1]
        if fmt == "{{.ID}}":
            return _ok("".join(f"{c.container_id}\n" for c in selected))
        state = lambda c: "running" if c.running else "exited"  # noqa: E731
        return _ok("".join(f"{c.container_id}\t{c.name}\t{state(c)}\n" for c in selected))

    @staticmethod
    def _inspect_line(container: FakeContainer, fmt: str) -> str:
        if fmt == DOCKER_INSPECT_FORMAT:
            status = "running" if container.running else "exited"
            return "\t".join(
                (
                    container.container_id,
                    f"/{container.name}",
                    container.started_at,
                    status,
                    container.image,
                )
            )
        if fmt == KIND_NODE_INSPECT_FORMAT:
            return "\t".join(
                (
                    container.container_id,
                    f"/{container.name}",
                    container.cluster or "<no value>",
                    container.role or "<no value>",
                    "true" if container.running else "false",
                    json.dumps(container.api_binding),
                )
            )
        raise AssertionError(f"unexpected inspect format {fmt!r}")
