# infra/kubernetes/platform/redis requirements

- **ID prefix:** `RDS`
- **Kind:** infrastructure unit
- **Owns:** the Redis server of a released environment: its version, its memory, that it keeps nothing, and which user may do what in it.
- **Does not own:** what a program does when Redis is slow or gone ([Cache](../../../../packages/foundation/cache/REQUIREMENTS.md)), what is kept in it and for how long ([caching rule](../../../../.agents/rules/caching.md)), or the messages and counts that go through it ([Story Play](../../../../packages/domain/story-play/REQUIREMENTS.md#best-effort), [API](../../../../apps/api/REQUIREMENTS.md)).

## Purpose

This unit runs the Redis through which the Worker tells open pages that something changed ([0009](../../../../docs/decisions/0009-redis-progress-hints.md)), and in which all copies of the API count requests together.
Where a hosted Redis is attached instead (KUB-4), this unit is not used.
Consumers: the API and the Worker.

## Promises

- **RDS-P1** **It holds nothing that anybody would miss.** When it is full it forgets what was used longest ago, and after a restart it is empty; the work goes on. No private word is left on a disk.
  For: [losing a derived copy loses no truth](../../../../docs/system/data-integrity.md#invariants), [erasure](../../../../docs/system/privacy-and-data-lifecycle.md#erasure), [Cache](../../../../packages/foundation/cache/REQUIREMENTS.md) (CA-P1).
- **RDS-P2** **Each program can do there only what it needs.** Nobody gets in without a name and a password, and nothing but the API and the Worker reaches it.
  For: [least secret per process](../../../../docs/system/security-boundaries.md#invariants), [separate Redis users](../../../../docs/decisions/0009-redis-progress-hints.md#decision), [Cache](../../../../packages/foundation/cache/REQUIREMENTS.md) (CA-P5).
- **RDS-P3** **The programs meet the Redis that they were tested with.** It has the version of the one in development and allows what they need: to tell open pages that something changed, and to count the requests of all copies of the API together. One check shows that it answers.
  For: [environment parity](../../../../docs/system/compatibility-and-delivery.md#environment-parity), [the API](../../../../apps/api/REQUIREMENTS.md) (API-29), [progress hints](../../../../docs/decisions/0009-redis-progress-hints.md#decision).

## Interface

### Offers

| Name                                                       | Kind    | Statements          |
| ---------------------------------------------------------- | ------- | ------------------- |
| `redis.redis.svc:6379`                                     | Service | RDS-1, RDS-3, RDS-5 |
| One user for each program                                  | user    | RDS-2, RDS-7        |
| `helmfile --environment <name> --selector name=redis test` | command | RDS-6               |

### Errors

None: Redis answers with its own errors, which [Cache](../../../../packages/foundation/cache/REQUIREMENTS.md) hands to its caller.

### Configuration

| Setting                                                 | Required | Checked by                       | Statements |
| ------------------------------------------------------- | -------- | -------------------------------- | ---------- |
| `services.redis.mode`                                   | No       | Rendering                        | RDS-1      |
| `redis.maxMemory`                                       | Yes      | Redis                            | RDS-4      |
| The Secret `redis-users`, with a password for each user | Yes      | The start: an empty one stops it | RDS-2      |

## Required behavior

### The server

- **RDS-1** One Redis runs at a pinned version, whose major version equals that of the development Redis. (for RDS-P3)
- **RDS-3** Redis writes nothing to a disk, neither a snapshot nor a log of its commands, and starts empty. (for RDS-P1)
- **RDS-4** The memory of Redis has the limit that the values give; when it is reached, keys that were not used for long are dropped and no write is refused. (for RDS-P1)
- **RDS-6** The `helm test` of the release logs in and runs `PING`. (for RDS-P3)

### Who gets in, and to what

- **RDS-2** Every connection logs in as a named user whose password comes from a Secret; the default user is off. (for RDS-P2)
- **RDS-5** Redis takes connections only from the API, the Worker, its release test and the Collector of OBR-2. (not built: the Collector) (for RDS-P2)
- **RDS-7** The API's user may count requests, and send and hear the notices of a change, and the Worker's may send them; neither may run a command that its program does not use.
  In development, [`cache`](../../../development/README.md#optional-redis-service) may do all of it.
  Without them, limits are not shared, and open pages learn of a change late. (for RDS-P2, RDS-P3)

## Services

None: the unit is a chart around an upstream image, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data                      | Kept until                                        | Erased by | Statements   |
| ------------------------- | ------------------------------------------------- | --------- | ------------ |
| Every key, in memory only | Its own time ends, room is needed, or Redis stops | Redis     | RDS-3, RDS-4 |

## Invariants

None: every rule that always holds stands under Required behavior.

## Bounds

| Policy value        | Value                                                         | Serves |
| ------------------- | ------------------------------------------------------------- | ------ |
| Memory for the keys | 64 MB, in [`defaults.yaml`](../../environments/defaults.yaml) | RDS-4  |

## Best effort

None: everything in Redis may be lost (RDS-3, RDS-4), and what a program does then is [Cache's](../../../../packages/foundation/cache/REQUIREMENTS.md).

## Concerns

| Concern                   | Answer                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Authorization             | RDS-2, RDS-5, RDS-7                                                                                                   |
| Untrusted input           | None: only the API and the Worker reach it (RDS-5).                                                                   |
| Secrets and personal data | RDS-2, RDS-3                                                                                                          |
| Concurrent calls          | None: Redis runs one command after the other, and `MULTI` keeps a count whole.                                        |
| Repetition and retry      | None: nothing is sent again by itself ([Cache](../../../../packages/foundation/cache/REQUIREMENTS.md)).               |
| A dependency fails        | None: Redis depends on no other service.                                                                              |
| Atomicity                 | None: the API counts in one step of its own (`MULTI`), and nothing else here belongs together.                        |
| Retention and erasure     | RDS-3, RDS-4                                                                                                          |
| Telemetry                 | None: the counts of the server are gathered by the [release observability](../observability/REQUIREMENTS.md) (OBR-2). |
| Paid or external calls    | None: Redis calls nobody.                                                                                             |

## Not required

- A second instance, Sentinel, Redis Cluster or encryption inside the cluster.

## Open questions

### Defects to fix

None is known.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

No question was found.
