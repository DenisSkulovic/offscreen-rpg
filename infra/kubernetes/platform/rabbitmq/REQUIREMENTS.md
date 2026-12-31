# infra/kubernetes/platform/rabbitmq requirements

- **ID prefix:** `MQ`
- **Kind:** infrastructure unit
- **Owns:** the message broker of a released environment, and which program may use what in it.
- **Does not own:** which work goes through a broker ([0015](../../../../docs/decisions/0015-background-work-mechanisms.md)), or how its messages are sent, repeated and given up (the set of the program that sends or takes them).

## Purpose

This unit keeps a RabbitMQ broker ready for work that has its shape: many independent short jobs, or one event that several parts have to learn of.
The first such work is the processing of payment events, and no application uses the broker yet.
Where a hosted broker is attached instead (KUB-4), this unit is not used.
The [topology file](chart/definitions/topology.json) is built, and development and the tests load it; the broker of a release is not, so its statements are targets.
Consumers: [development](../../../development/REQUIREMENTS.md) (DEV-80) and `scripts/test-services.sh`.

## Promises

- **MQ-P1** **A place for messages is ready when the first work needs one.** One program can leave a message there for another. An environment turns it on with a single setting, it keeps the messages that their sender asked it to keep when it restarts, and one check shows that a message goes through. This is not built yet.
  For: [background work by its kind](../../../../docs/decisions/0015-background-work-mechanisms.md#decision), [kept for later consumers](https://github.com/DenisSkulovic/offscreen-rpg/issues/176), [admitted work survives](../../../../docs/system/durability-and-recovery.md#required-behavior).
- **MQ-P2** **Each program reaches only its own messages.** No program holds the key to all of them, and nobody outside gets to it. This is not built yet.
  For: [least secret per process](../../../../docs/system/security-boundaries.md#invariants), [trust boundaries](../../../../docs/system/security-boundaries.md#trust-boundaries).

## Interface

Of these, only the topology file is built.

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| The broker, over AMQP | Service | MQ-1, MQ-4 |
| A user and a virtual host for each consumer | user | MQ-3 |
| `chart/definitions/topology.json`: the virtual host `billing`, its exchanges, queues, policies and rights | file | MQ-6 to MQ-8 |
| `helmfile --environment <name> --selector name=rabbitmq test` | command | MQ-5 |

### Errors

None: the broker answers with the errors of AMQP, which its consumer handles.

### Configuration

| Setting | Required | Checked by | Statements |
| --- | --- | --- | --- |
| `services.rabbitmq.mode` | No | Rendering | MQ-1 |
| The number of replicas | No | The operator | MQ-1 |
| The Secret of each consumer's user | Yes | The operator | MQ-3 |

## Required behavior

### A broker that is ready

- **MQ-1** The RabbitMQ Cluster Operator, at a pinned version, runs one broker with the number of replicas that the values give, and with storage that outlives a restart. (not built) (for MQ-P1)
- **MQ-5** The `helm test` of the release sends and takes one message on a virtual host of its own. (not built) (for MQ-P1)

### The queues of payment events

- **MQ-6** A [definitions file](https://www.rabbitmq.com/docs/definitions), loaded at the broker's start, declares the virtual host `billing`.
  Its durable direct exchange `billing.events` hands the key `stripe.event.received` to the quorum queue `billing.stripe-events`.
  That queue holds at most 10000 messages and refuses the next.
  Without it, a program would need the right to declare queues. (for MQ-P1)
- **MQ-7** A message refused without requeue, or returned more than five times, moves once to the quorum queue `billing.stripe-events.dead`, through `billing.dead`.
  It waits there at most 14 days, among at most 10000.
  Returned means by `basic.reject` with requeue or a lost channel, never by `basic.nack`.
  Without it, a message that breaks its taker comes back for ever. (for MQ-P1)

### Who gets in, and to what

- **MQ-3** Each consumer gets a user of its own from a Secret, with rights on its own virtual host only; the administrator's credential, which the operator makes, goes to no application. (not built) (for MQ-P2)
- **MQ-4** The broker and its management interface are reachable only inside the cluster. (not built) (for MQ-P2)
- **MQ-8** In `billing`, the user `api` may only publish to `billing.events`, and the user `billing-worker` may only read `billing.stripe-events`.
  Neither may declare or delete anything.
  Without it, a fault of one program could lose the messages of another. (for MQ-P2)

## Services

None: the unit is the values of an operator, and holds no server-side logic.

## Folders

None: this section lists the source of packages and apps; the files of this unit are in the [README](README.md#source-map).

## Owned data

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| The messages, on a volume | Their consumer has taken them | The broker | MQ-1 |
| The volume itself | The environment is torn down | The teardown, which is not built | KUB-20, KUB-21 |

## Invariants

None: every rule that always holds stands under Required behavior.

## Bounds

| Policy value | Value | Serves |
| --- | --- | --- |
| Returns of a message before it is a dead letter | `delivery-limit` in the topology file | MQ-7 |
| Messages that wait, and the age of a dead letter | `max-length` and `message-ttl` there | MQ-6, MQ-7 |

## Best effort

None: what is lost or repeated between a sender and a consumer is stated in the consumer's own set.

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | MQ-3, MQ-4, MQ-8 |
| Untrusted input | None: only our own programs reach the broker (MQ-4), and there is none yet. |
| Secrets and personal data | MQ-3; whether a message may hold private text is decided with the first consumer. |
| Concurrent calls | None: how messages are shared among takers is set with the first consumer. |
| Repetition and retry | None: delivery is [at least once](../../../../docs/decisions/0015-background-work-mechanisms.md); the consumer copes. |
| A dependency fails | None: the broker depends on no other service. |
| Atomicity | None: a message and a change of the database are not one step; the consumer's set says how both happen. |
| Retention and erasure | MQ-7; what a message may hold is stated in the set of its sender. |
| Telemetry | None: the counts of the broker are gathered by the [release observability](../observability/REQUIREMENTS.md) (OBR-2). |
| Paid or external calls | None: the broker calls nobody. |

## Not required

- A consumer, encryption inside the cluster, or a link to another broker (federation, shovels).

## Open questions

### Defects to fix

No defect was found: nothing is built, and nothing waits for it.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

No question was found.
