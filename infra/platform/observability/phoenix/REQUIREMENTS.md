# infra/platform/observability/phoenix requirements

- **ID prefix:** `OBP`
- **Kind:** infrastructure unit
- **Owns:** the Phoenix service of one checkout, which receives, keeps and shows what AI agents did step by step, the relay in front of it, and whether `pnpm dev` hands the Worker what it needs to send.
- **Does not own:** what a trace contains and its bounds (the package that runs the agent, today [Story Play](../../../../packages/domain/story-play/REQUIREMENTS.md), and the tracer of [Observability](../../../../packages/foundation/observability/REQUIREMENTS.md)), sending it ([the Worker](../../../../apps/worker/REQUIREMENTS.md)), setting up, starting and stopping the service, its secrets, its memory limits and its data ([development services](../../../development/REQUIREMENTS.md)), and the logs, metrics and traces of the applications ([development Grafana group](../dev/REQUIREMENTS.md)).

## Purpose

Phoenix is a program made for following the work of AI agents.
Here it is to show each attempt of an agent step by step, its calls of models and tools included, without the private texts that the agent read or wrote.
Consumers: the developer, and one sender today, the Storyteller's turn, which [the Worker](../../../../apps/worker/REQUIREMENTS.md) is to send and does not send yet (WRK-54).

## Promises

- **OBP-P1** **What an agent did can be followed and compared.** Phoenix is made for this: it shows what an attempt of an agent did step by step, and one attempt beside another. It is ready to receive the steps, and nothing arrives in it yet, because no application sends. Until then the Grafana group shows an attempt.
  For: [Storyteller attempts are observable in development](../../../../docs/system/observability-and-operability.md#telemetry), [why Phoenix](../../../../docs/decisions/0013-opentelemetry.md#considered-options), [the Worker](../../../../apps/worker/REQUIREMENTS.md) (WRK-54, WRK-55).
- **OBP-P2** **Only the developer gets in, and nothing gets out.** Looking needs a password and sending needs a key. Phoenix can reach no other computer. One gap is left: signing in to the Phoenix of one checkout signs the developer out of another's.
  For: [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation), [least secret per process](../../../../docs/system/security-boundaries.md#invariants).
- **OBP-P3** **The applications do not need it.** They start with Phoenix or without it. Where a key for sending was saved and sending cannot work, one line says why.
  For: [optional activation](../../../../docs/system/observability-and-operability.md#telemetry), [telemetry never changes an outcome](../../../../docs/system/observability-and-operability.md#invariants).
- **OBP-P4** **Old records go by themselves.** What is older than a week is deleted, at the latest after about two while Phoenix runs.
  For: [telemetry cannot exhaust resources](../../../../docs/system/performance-and-capacity.md#invariants), [bounded workstation resources](../../../../docs/decisions/0013-opentelemetry.md#decision-drivers).

## Interface

### Offers

| Name                                                                    | Kind      | Statements                                                                  |
| ----------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------- |
| `pnpm dev:service phoenix setup`, `up`, `stop`, `restart`, `ps`, `logs` | command   | [DEV-3, DEV-7, DEV-8, DEV-14, DEV-54](../../../development/REQUIREMENTS.md) |
| Phoenix's web interface and REST API, on `127.0.0.1`                    | interface | OBP-1, OBP-2, OBP-20                                                        |
| OTLP over HTTP at `/v1/traces`, on the same port                        | interface | OBP-2, OBP-11, OBP-19                                                       |

### Errors

Those of setup, start and stop are in the [development services](../../../development/REQUIREMENTS.md#errors).

| Error                                               | Means                                            | What changed | Statements |
| --------------------------------------------------- | ------------------------------------------------ | ------------ | ---------- |
| `agent tracing is off (<why>); starting without it` | No refusal: the Worker starts, and sends nothing | Nothing      | OBP-11     |

### Configuration

| Setting                                                                 | Required      | Checked by            | Statements |
| ----------------------------------------------------------------------- | ------------- | --------------------- | ---------- |
| `PHOENIX_API_KEY`, the only entry of `.env.phoenix.ingest`, mode `0600` | To send steps | The launcher, Phoenix | OBP-11     |
| `AGENT_TRACING_ENDPOINT`, `AGENT_TRACING_API_KEY`, handed to the Worker | No            | The Worker (WRK-54)   | OBP-11     |

## Required behavior

### Way in and out

Constrained by [development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation).

- **OBP-1** Phoenix is attached only to a network that has no route outside the service.
  The one published port belongs to the relay, a small program that hands on what arrives there. (for OBP-P2)
- **OBP-2** Phoenix shows and takes nothing without authentication, except that it tells its version: the web interface needs a login, and the REST API and the sending of steps need an API key. (for OBP-P2)
- **OBP-20** The names of Phoenix's sign-in cookies differ between two checkouts. (not built)
  Without it, a browser, which does not tell ports apart, keeps only the last sign-in. (for OBP-P2)
- **OBP-3** Phoenix loads no external resources, sends no product telemetry, and has its agent assistant, MCP server and model providers turned off. (for OBP-P2)

### Storage

- **OBP-19** A step that is sent with an accepted key is shown in the project that it names. (for OBP-P1)
- **OBP-5** Phoenix deletes traces that are older than seven days; it looks for them once a week while it runs. (for OBP-P4)

### Sending or not

Constrained by [optional activation](../../../../docs/system/observability-and-operability.md#telemetry).

- **OBP-11** When a valid `.env.phoenix.ingest` exists and this checkout's running Phoenix accepts its key, `pnpm dev` starts the Worker with the address for traces and the key.
  Otherwise it starts the Worker without them, and one line says which condition failed, or nothing where that file does not exist. (for OBP-P1, OBP-P3)

## Services

None: the service is Compose and configuration, and its commands are part of the [launcher](../../../development/README.md).

## Folders

None: the unit has no `src/`; its one file, `haproxy.cfg`, is the relay that hands the published port on to Phoenix.

## Owned data

| Data                                                | Kept until                                                          | Erased by                                                    | Statements                                             |
| --------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Volume `<project>-phoenix_phoenix-data`: traces     | 7 days old, up to about 14: Phoenix looks once a week while it runs | Phoenix                                                      | OBP-5, OBP-19                                          |
| The same volume: the administrator and the API keys | Somebody deletes them                                               | The developer, in Phoenix or by hand; a command is not built | [DEV-14, DEV-50](../../../development/REQUIREMENTS.md) |

## Invariants

None: that a stopped, absent or failing Phoenix never changes what a running Worker does is kept by the tracer and the Worker ([Observability](../../../../packages/foundation/observability/REQUIREMENTS.md): OBS-28, OBS-31, OBS-50; [the Worker](../../../../apps/worker/REQUIREMENTS.md): WRK-54).

## Bounds

| Policy value | Value                                                                                                 | Serves |
| ------------ | ----------------------------------------------------------------------------------------------------- | ------ |
| Retention    | `PHOENIX_DEFAULT_RETENTION_POLICY_DAYS` in [`compose.phoenix.yaml`](../../../../compose.phoenix.yaml) | OBP-5  |

The limit of memory is [DEV-4](../../../development/REQUIREMENTS.md).

## Best effort

None: what is lost while Phoenix is stopped or refuses the key is listed under [Not required](#not-required).

## Concerns

| Concern                   | Answer                                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | OBP-2                                                                                                                               |
| Untrusted input           | OBP-2; what a step may hold is checked before it is sent ([OBS-26](../../../../packages/foundation/observability/REQUIREMENTS.md)). |
| Secrets and personal data | OBP-1, OBP-20; no private text is sent ([OBS-49](../../../../packages/foundation/observability/REQUIREMENTS.md)).                   |
| Concurrent calls          | None: two commands at once meet in Docker Compose, which leaves the service as the definition says.                                 |
| Repetition and retry      | None: the relay sends nothing again; what the tracer repeats is its own matter.                                                     |
| A dependency fails        | OBP-11                                                                                                                              |
| Atomicity                 | None: Phoenix stores each step by itself, and an attempt with a part of its steps is still of use.                                  |
| Retention and erasure     | OBP-5; the volume by [DEV-50](../../../development/REQUIREMENTS.md).                                                                |
| Telemetry                 | OBP-3                                                                                                                               |
| Paid or external calls    | OBP-1, OBP-3                                                                                                                        |

## Not required

- The words that an agent was given or wrote: they are not sent, and showing them here would first need [a record of every look and a way to erase](../../../../docs/decisions/0013-opentelemetry.md#consequences). What the model received and answered is shown by [development inspection](../../../../docs/guides/story-play.md#inspection-panels-optional).
- Importing or reconstructing past traces: no way in exists. Should one be added, it must label what it imported ([imported history is labelled](../../../../docs/system/observability-and-operability.md#telemetry)).
- Noticing a key that was revoked while the Worker runs: the check is made when the Worker starts.
- Encryption on loopback, more than the one administrator, and isolation from other users of the same machine ([development and release separation](../../../../docs/system/security-boundaries.md#development-and-release-separation)).
- Keeping steps that are sent while Phoenix is stopped or refuses the key: they are lost, and nothing in between holds them (OBS-31).

## Open questions

### Defects to fix

- **Defect:** Phoenix shows nothing, because the Worker does not send: [the Worker](../../../../apps/worker/REQUIREMENTS.md#required-behavior), WRK-54 and WRK-55. Waits: OBP-P1.
- **Defect:** Phoenix gives its sign-in cookies fixed names, and has no setting for them, so two checkouts sign each other out. A browser profile for each checkout helps meanwhile. Decides: the tech lead, how. Waits: OBP-P2, OBP-20.

### Questions for the owner

None was found.

### For the tech lead to find out

None was found.
