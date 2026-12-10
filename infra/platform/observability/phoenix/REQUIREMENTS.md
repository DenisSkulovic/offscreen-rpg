# Development Phoenix requirements

Component requirements of the development Phoenix service (Phoenix and its relay in [`compose.phoenix.yaml`](../../../../compose.phoenix.yaml), the relay configuration in this directory, `pnpm dev:service phoenix` and the story Worker's tracing activation in `pnpm dev`), ID prefix `OBP`. **Owns:** receiving, keeping and showing the Storyteller's agent metadata traces of the Worker running from this checkout, and the commands that operate the service. **Does not own:** what a trace contains and its bounds ([Story Play's trace vocabulary](../../../../packages/domain/story-play/REQUIREMENTS.md) and the [observability package's tracer](../../../../packages/foundation/observability/REQUIREMENTS.md)), the logs, metrics and request traces of the applications ([development Grafana group](../dev/REQUIREMENTS.md)), or the platform-wide guarantees ([observability and operability](../../../../docs/system/observability-and-operability.md)). Operating steps are in the [agent tracing guide](../../../../docs/guides/agent-tracing.md).

## Purpose

Let a developer follow each Storyteller attempt of the Worker running from this checkout as a content-free trajectory in Phoenix, without Phoenix ever being needed for the Worker to run ([Storyteller attempts are observable in development](../../../../docs/system/observability-and-operability.md#telemetry)).

## Required behavior

**Ingress and isolation.** Constrained by [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).

- **OBP-1** The service publishes exactly one host port, on `127.0.0.1`, through its relay. Phoenix itself publishes no port and is attached only to a network with no route outside the service.
- **OBP-2** Every Phoenix interface needs authentication: the web interface a login, the REST API and trace ingest an API key. The administrator's initial password and the signing secret are generated for this checkout at setup and kept in a file only its owner can read.
- **OBP-3** Phoenix loads no external resources, sends no product telemetry, and has its agent assistant, MCP server and model providers turned off. (inspection)

**Storage.**

- **OBP-4** Traces, users and API keys live in a volume of this checkout's Phoenix project; stopping or restarting the service keeps them.
- **OBP-5** Phoenix deletes traces older than its retention.

**Operation.** Constrained by [operator control](../../../../docs/system/observability-and-operability.md#operator-control) and the [infrastructure lifecycle](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle).

- **OBP-6** `setup <port>` writes this checkout's port and Phoenix secrets to private files and changes nothing in Docker. If either file exists, or the port collides with a port this checkout already uses, it refuses and writes nothing.
- **OBP-7** The service belongs to this checkout when its Compose project is this checkout's project name with `-phoenix` appended and every container of that project was created from this checkout's directory. Every command refuses a project of that name created elsewhere and never stops, removes, adopts or changes it.
- **OBP-8** `up` creates the service, or starts this checkout's existing one, and succeeds only when Phoenix answers through the relay on the loopback port within the start bound; otherwise it says so and leaves the service in place.
- **OBP-9** `ps` and `logs` only read. `stop` stops both members and keeps their data. `restart` restarts both and waits as `up` does.
- **OBP-10** No command removes a container or volume, prunes, or pulls an image. (inspection)

**Activation.** Constrained by [optional activation](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBP-11** When this checkout has an ingest key file (mode `0600`, `PHOENIX_API_KEY` its only entry), its Phoenix is running and Phoenix accepts the key, `pnpm dev` starts the story Worker with `AGENT_TRACING_ENDPOINT` set to the loopback trace endpoint and `AGENT_TRACING_API_KEY` set to the key. Otherwise it starts the Worker without them and prints one line saying which condition failed; neither case stops the Worker from starting. Without an ingest key file it prints nothing.
- **OBP-12** Only the story Worker receives the ingest key. No application receives the administrator password or the signing secret.

## Invariants

- **OBP-13** A stopped, absent or failing Phoenix never affects the Worker's outcomes ([telemetry never changes an outcome](../../../../docs/system/observability-and-operability.md#invariants)).

## Bounds

- **OBP-14** **Limit:** Phoenix and the relay each run under a memory ceiling.
- **Policy:** memory ceilings: `deploy.resources.limits` in [`compose.phoenix.yaml`](../../../../compose.phoenix.yaml); retention: `PHOENIX_DEFAULT_RETENTION_POLICY_DAYS` there (Phoenix sweeps weekly, so a trace can stay up to about twice the retention); start bound: [`infra/development/phoenix.mjs`](../../../development/phoenix.mjs).

## Best effort

- **OBP-15** The Worker's tracer exports through a bounded queue ([OBS-31](../../../../packages/foundation/observability/REQUIREMENTS.md#bounds)); traces sent while Phoenix is stopped or refusing the key are lost.

## Not required

- What a trace contains, and full story content: the trace vocabulary is content-free by design.
- Importing or reconstructing past traces: no import path exists. Should one be added, it must label what it imported ([imported history is labelled](../../../../docs/system/observability-and-operability.md#telemetry)).
- Detecting a key revoked while the Worker runs: the check is made when the Worker starts.
- Transport encryption on loopback, more than the one administrator, and isolation from other users of the same machine.
- Recreating, resetting or deleting the service or its data: done with Docker directly, by the developer.
