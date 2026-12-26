# infra/platform/observability/phoenix requirements

- **ID prefix:** `OBP`
- **Kind:** infrastructure unit
- **Owns:** the Phoenix service of one checkout with its relay, which receives, keeps and shows the steps of the Storyteller, the commands that operate it, and whether `pnpm dev` hands the Worker what it needs to send.
- **Does not own:** what a trace contains and its bounds ([Story Play](../../../../packages/domain/story-play/REQUIREMENTS.md) and the tracer of [Observability](../../../../packages/foundation/observability/REQUIREMENTS.md)), sending it ([the Worker](../../../../apps/worker/REQUIREMENTS.md)), and the logs, metrics and traces of the applications ([development Grafana group](../dev/REQUIREMENTS.md)).

## Purpose

Phoenix is a program made for following the work of AI agents; here it is to show each attempt of the Storyteller step by step, without a word of the story ([Storyteller attempts are observable in development](../../../../docs/system/observability-and-operability.md#telemetry)).
Consumers: the developer, and [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-54), which does not send to it yet.

## Promises

- **OBP-P1** **The steps of the Storyteller can be followed.** Phoenix is ready to receive the steps of each attempt and to show them. Nothing arrives in it yet, because the Worker does not send; until then the Grafana group shows an attempt.
  For: [Storyteller attempts are observable in development](../../../../docs/system/observability-and-operability.md#telemetry), [the decision for Phoenix](../../../../docs/decisions/0013-opentelemetry.md#decision), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-54, WRK-55).
- **OBP-P2** **Only the developer gets in, and nothing gets out.** Looking needs a password and sending needs a key, both of this checkout alone. No other computer can reach Phoenix, and Phoenix can reach no other computer.
  For: [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation), [least secret per process](../../../../docs/system/security-boundaries.md#invariants).
- **OBP-P3** **The Worker does not need it.** The Worker starts with Phoenix or without it. Where somebody has prepared the sending and it cannot work, one line says why.
  For: [optional activation](../../../../docs/system/observability-and-operability.md#telemetry), [telemetry never changes an outcome](../../../../docs/system/observability-and-operability.md#invariants).
- **OBP-P4** **It takes a limited share of the computer.** Phoenix has a limit of memory, and deletes what is older than a week, at the latest after about two while it runs.
  For: [telemetry cannot exhaust resources](../../../../docs/system/performance-and-capacity.md#invariants), [bounded workstation resources](../../../../docs/decisions/0013-opentelemetry.md#decision-drivers).
- **OBP-P5** **It is this checkout's own, and says how it stands.** A command works on the Phoenix of this checkout only and keeps what was recorded. A start counts as done only when Phoenix answers.
  For: [infrastructure lifecycle](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [failures leave a safe next step](../../../../docs/system/observability-and-operability.md#operator-control), [independent checkouts](../../../../docs/system/engineering-environment.md#local-environments).

## Interface

### Offers

| Name                                                           | Kind      | Statements                    |
| -------------------------------------------------------------- | --------- | ----------------------------- |
| `pnpm dev:service phoenix setup <port>`                        | command   | OBP-6, OBP-17                 |
| `pnpm dev:service phoenix up`, `stop`, `restart`, `ps`, `logs` | command   | OBP-7 to OBP-10               |
| Phoenix's web interface and REST API, on `127.0.0.1`           | interface | OBP-1, OBP-2                  |
| OTLP over HTTP at `/v1/traces`, on the same port               | interface | OBP-2, OBP-11, OBP-15, OBP-19 |

### Errors

Every refusal is one line that begins with `dev:`, and ends the command with a status other than zero.

| Error                                                      | Means                                                          | What changed               | Statements |
| ---------------------------------------------------------- | -------------------------------------------------------------- | -------------------------- | ---------- |
| `Phoenix is not configured for this checkout; run: …`      | Phoenix was never set up                                       | Nothing                    | OBP-6      |
| `phoenix state already exists; …`, or the port must differ | Setup ran before, or the port is taken                         | Nothing                    | OBP-6      |
| `Phoenix service was not confirmed as this checkout's`     | A container of that project was created from another directory | Nothing                    | OBP-7      |
| `Phoenix did not answer on 127.0.0.1:<port>; …`            | It did not become ready in time                                | The service stays as it is | OBP-8      |
| `agent tracing is off (<why>); starting without it`        | No refusal: the Worker starts, and sends nothing               | Nothing                    | OBP-18     |

### Configuration

| Setting                                                                 | Required      | Checked by            | Statements     |
| ----------------------------------------------------------------------- | ------------- | --------------------- | -------------- |
| The port that is given to `setup`                                       | Yes           | `setup`, `up`         | OBP-1, OBP-6   |
| `PHOENIX_API_KEY`, the only entry of `.env.phoenix.ingest`, mode `0600` | To send steps | The launcher, Phoenix | OBP-11, OBP-18 |
| `AGENT_TRACING_ENDPOINT`, `AGENT_TRACING_API_KEY`, handed to the Worker | No            | The Worker (WRK-54)   | OBP-11, OBP-12 |

## Required behavior

### Way in and out

Constrained by [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).

- **OBP-1** The service publishes exactly one host port, on `127.0.0.1`, through its relay; Phoenix itself publishes none. (for OBP-P2)
- **OBP-16** Phoenix is attached only to a network that has no route outside the service.
  Without it, what Phoenix keeps could leave the computer. (for OBP-P2)
- **OBP-2** Phoenix shows and takes nothing without authentication, except that it tells its version: the web interface needs a login, and the REST API and the ingest of traces need an API key. (for OBP-P2)
- **OBP-17** The administrator's first password and the signing secret are made for this checkout at setup and kept in a file that only its owner can read. (for OBP-P2)
- **OBP-3** Phoenix loads no external resources, sends no product telemetry, and has its agent assistant, MCP server and model providers turned off. (for OBP-P2)

### Storage

- **OBP-19** A step that is sent with an accepted key is shown in the project that it names. (for OBP-P1)
- **OBP-4** Traces, users and API keys live in a volume of this checkout's Phoenix project; stopping or restarting the service keeps them. (for OBP-P5)
- **OBP-5** Phoenix deletes traces that are older than its retention. (for OBP-P4)

### Operating it

Constrained by [operator control](../../../../docs/system/observability-and-operability.md#operator-control) and the [infrastructure lifecycle](../../../../docs/system/observability-and-operability.md#infrastructure-lifecycle).

- **OBP-6** `setup <port>` writes this checkout's port and Phoenix's secrets to private files and changes nothing in Docker.
  If either file exists, or the port collides with a port that this checkout already uses, it refuses and writes nothing. (for OBP-P5)
- **OBP-7** The service belongs to this checkout when its Compose project is this checkout's project name with `-phoenix` appended and every container of it was created from this checkout's directory.
  Every command refuses a project of that name that was created elsewhere, and never stops, removes, adopts or changes it. (for OBP-P5)
- **OBP-8** `up` creates the service or starts the existing one, and succeeds only when Phoenix answers through the relay on the loopback port within the start bound; otherwise it says so and leaves the service in place. (for OBP-P5)
- **OBP-9** `ps` and `logs` only read, `stop` stops both members and keeps their data, and `restart` restarts both and waits as `up` does. (for OBP-P5)
- **OBP-10** No command deletes a volume, prunes, or pulls an image; `up` replaces a container only when its definition has changed. (inspection) (for OBP-P5)

### Sending or not

Constrained by [optional activation](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBP-11** When this checkout has a valid ingest key file, its Phoenix runs and Phoenix accepts the key, `pnpm dev` starts the story Worker with `AGENT_TRACING_ENDPOINT` set to the loopback trace endpoint and `AGENT_TRACING_API_KEY` set to the key. (for OBP-P1)
- **OBP-18** Otherwise `pnpm dev` starts the Worker without the two, and prints one line that says which condition failed, or nothing where there is no ingest key file. (for OBP-P3)
- **OBP-12** Only the story Worker receives the ingest key, and no application receives the administrator's password or the signing secret. (for OBP-P2)

## Services

None: the service is Compose and configuration, and its commands are part of the [launcher](../../../development/README.md).

## Files

None: the unit has no `src/`; its one file, `haproxy.cfg`, is the relay that hands the published port on to Phoenix.

## Owned data

| Data                                                        | Kept until                                                          | Erased by                            | Statements           |
| ----------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------ | -------------------- |
| Volume `<project>-phoenix_phoenix-data`: traces             | 7 days old, up to about 14: Phoenix looks once a week while it runs | Phoenix                              | OBP-4, OBP-5, OBP-19 |
| The same volume: the administrator and the API keys         | Somebody deletes them                                               | The developer, in Phoenix or by hand | OBP-4                |
| `.env.phoenix.ports`, `.env.phoenix`, `.env.phoenix.ingest` | Somebody deletes them                                               | The developer, by hand               | OBP-6, OBP-17        |

## Invariants

None: that a stopped, absent or failing Phoenix never changes what a running Worker does is kept by the tracer and the Worker ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md): OBS-28, OBS-31, OBS-50; [the Worker](../../../../apps/worker/REQUIREMENTS.md): WRK-54).

## Bounds

- **OBP-14** **Limit:** Phoenix and the relay each run under a memory ceiling. (for OBP-P4)

| Policy value    | Value                                                                                   | Serves |
| --------------- | --------------------------------------------------------------------------------------- | ------ |
| Memory ceilings | `deploy.resources.limits` in [`compose.phoenix.yaml`](../../../../compose.phoenix.yaml) | OBP-14 |
| Retention       | `PHOENIX_DEFAULT_RETENTION_POLICY_DAYS` in the same file                                | OBP-5  |
| Start bound     | `START_BOUND_MS` in [`phoenix.ts`](../../../development/phoenix.ts)                     | OBP-8  |

## Best effort

- **OBP-15** Traces that are sent while Phoenix is stopped or refuses the key are lost: nothing in between keeps them. (inspection) (for OBP-P3)

## Concerns

| Concern                   | Answer                                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | OBP-2, OBP-7                                                                                                                        |
| Untrusted input           | OBP-2; what a step may hold is checked before it is sent ([OBS-26](../../../../packages/foundation/observability/REQUIREMENTS.md)). |
| Secrets and personal data | OBP-12, OBP-16, OBP-17; no story text is sent ([OBS-49](../../../../packages/foundation/observability/REQUIREMENTS.md)).            |
| Concurrent calls          | None: two commands at once meet in Docker Compose, which leaves the service as the definition says.                                 |
| Repetition and retry      | OBP-6, OBP-8                                                                                                                        |
| A dependency fails        | OBP-8, OBP-18                                                                                                                       |
| Atomicity                 | OBP-6                                                                                                                               |
| Retention and erasure     | OBP-4, OBP-5                                                                                                                        |
| Telemetry                 | OBP-3; `ps` and `logs` show how the service itself is doing (OBP-9).                                                                |
| Paid or external calls    | OBP-3, OBP-10, OBP-16                                                                                                               |

## Not required

- The words of a story, a prompt or an answer: they are not sent, and showing them here would first need [a record of every look and a way to erase](../../../../docs/decisions/0013-opentelemetry.md#consequences). What the model received and answered is shown by [development inspection](../../../../docs/guides/story-play.md#inspection-panels-optional).
- Importing or reconstructing past traces: no way in exists. Should one be added, it must label what it imported ([imported history is labelled](../../../../docs/system/observability-and-operability.md#telemetry)).
- Noticing a key that was revoked while the Worker runs: the check is made when the Worker starts.
- Encryption on loopback, more than the one administrator, and isolation from other users of the same machine ([development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Resetting or deleting the service or its data: done with Docker, by the developer.

## Open questions

### Defects to fix

- **Defect:** Phoenix shows nothing, because the Worker does not send: [the Worker](../../../../apps/worker/REQUIREMENTS.md#required-behavior), WRK-54 and WRK-55. Waits: OBP-P1.

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** what will a developer do in Phoenix that Grafana does not already show? Tempo shows the same steps of an attempt today, and [the decision](../../../../docs/decisions/0013-opentelemetry.md#decision) for Phoenix was taken for judging the quality of agents. Recommended: build WRK-54 together with the first such evaluation, and leave Phoenix unstarted until then. Decides: the tech lead. Waits: OBP-P1.
