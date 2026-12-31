# Background work | processes that outlive a request, and how Temporal runs them

**Owns:** how work outside a request is cut into processes and steps, what each step guarantees, how a process ends, waits, is repaired and shares capacity, and the settings every Temporal Workflow and Activity has. **Does not own:** which mechanism a kind of work gets ([decision 0015](../../../docs/decisions/0015-background-work-mechanisms.md)), what must survive a failure ([durability and recovery](../../../docs/system/durability-and-recovery.md)), the files and services it is written in ([service structure](../../rules/service-structure.md)), how running work meets a new release ([compatibility](../../../docs/system/compatibility-and-delivery.md#durable-execution)), or tests ([integration testing](../../rules/integration-testing.md)).

Every sentence is binding. **An engine invents nothing.** Everything Temporal does could be built from RabbitMQ and PostgreSQL: a stored list of finished steps, timers, and messages delivered at least once. It takes that work off us. It does not make a step safe to repeat, does not decide what is true, and does not know our business. So the first part holds for every mechanism, and the second only says how it is done in Temporal.

## The words

| Word               | Means                                                                                  | Example                                     |
| ------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------- |
| **Transaction**    | One atomic change in PostgreSQL, with no effect outside it                             | A choice is recorded and its work admitted  |
| **Job**            | One bounded step, repeated as a whole                                                  | Deleting one discarded image                |
| **Process**        | Several steps toward one outcome, where finished steps must survive a crash            | Writing one passage                         |
| **Reconciliation** | A pass that compares what is recorded with what is running, and repairs the difference | Starting admitted work whose start was lost |

Take the first word in this table that is enough. A change that fits in one transaction gets no job, and a job gets no process.

## Principles for every mechanism

1. **A process is one business outcome with a life of its own.** It has its own start, end, failure and repetition. Work is split into two processes only when those differ, never because the functions, screens or names differ. Two kinds of work with the same steps and different content are one process with different input.
2. **Nothing runs while a person decides.** Waiting for a choice, a review or a payment is a state in PostgreSQL. The person's answer starts the next process.
3. **Commit first, then start.** The transaction that accepts the work stores a record that is enough to start it. The start comes after the commit, has a short deadline, and its failure is no refusal. This record is the outbox; a second table for it is not added.
4. **PostgreSQL says what is true, the engine says where the process stands.** A participant, a payment or another package never depends on the engine's history. The other way round, no table records which step comes next. A record of an effect (sent, stored, charged) is not a copy of the history: it is what makes the step safe to repeat, and it stays.
5. **A step is what you want to repeat alone.** Cut between two steps only where the first has an effect that must not be repeated or lost when the second fails: a paid call, a send, a change others can see. Reads, checks and transactions that lead to one effect are one step with it.
6. **Every step may run twice, also at the same time.** Its identity is stable over all repetitions. It reads its record first and answers from it. An effect outside PostgreSQL is marked as begun in a committed transaction before it is sent; when its outcome is unknown, it is read, never sent again.
7. **A step reports what happened, the process decides what comes next.** The answer of a step is a business outcome (`accepted`, `refused`, `ready`, `timed_out`), never the name of the next step. Whether something is allowed, paid or valid is decided in the step, by its service.
8. **An expected failure is an answer, an unexpected one is an error.** A refusal, a withdrawal or a supplier's "no" is returned, and the process records its end. An error means the outcome is not known here; it is repeated within limits.
9. **A process that cannot go on stops, and one reconciliation ends it.** When the repetitions of a step are used up, the process fails and records nothing. It does not catch the error to write an end of its own: usually the database it would write to is what failed, an earlier try may still be running, and there would be two ways to end the same work. Reconciliation waits until the engine says that the execution is over, settles what it left open and records the end.
10. **Reconciliation is a safety net with one duty.** It starts what was not started and ends what was left behind. No normal case waits for it, it repeats no effect, and no other upkeep rides along: each chore is a job of its own. It takes a bounded number of rows, the longest unexamined first, and one bad row does not stop the others.
11. **Every wait has an end that the business knows.** A deadline is a time stored with the work. Reaching it is an ordinary outcome that the process handles.
12. **Repair goes before begun work, and begun work before new work.** Under load the new work waits, because giving up begun work wastes what was already paid. Within one rank, capacity is shared between people.

## In Temporal

**Workflow**

- One exported function for each process. It reads as the steps in their order, and holds only order, timers and the answers so far. The [sandbox rules](../nest/stack-server.md#temporal-messaging-and-background-work) apply.
- Its id is the id of the record that admitted it, with the kind in front, so that a second start finds the first. Its input is that id and nothing that can be read by it.
- **No Child Workflow** unless the part has an outcome, a cancellation or a history size of its own. In doubt it is an Activity.
- **A run timeout is a last limit, not a deadline.** Temporal [advises against it](https://docs.temporal.io/encyclopedia/detecting-workflow-failures), because it ends a Workflow without letting it act. We set one only where a reconciliation ends the work, and longer than all business deadlines of the process together.

**Activity**

- It calls one method of one service, and passes on the cancellation signal.
- **Every Activity states these four settings.** A missing one is a finding.

| Setting                  | Value                                                               | Why                                                                                                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startToCloseTimeout`    | The longest honest try, below the Worker's drain time               | A lost try is noticed at the latest then                                                                                                                                                                                                                       |
| `heartbeatTimeout`       | 30 seconds                                                          | The Worker sends the heartbeats. Without this setting it sends none: a lost Worker is noticed only at the end of the try, and a running try [never hears](https://docs.temporal.io/encyclopedia/detecting-activity-failures) that it was cancelled or replaced |
| `retry`                  | A limit in number, or in time with `scheduleToCloseTimeout`         | Together the pauses last at least a minute, so that a short outage of the database ends nothing. Fewer only where the step itself gives up on purpose                                                                                                          |
| `nonRetryableErrorTypes` | The payload errors, and any other error that no repetition can cure | Repeating them only delays the end                                                                                                                                                                                                                             |

- The Workflow leaves `cancellationType` at the SDK's default, which waits until the running try has ended.
- Large values stay out of its input and answer: it passes an id, or a value that the next step needs and nobody has stored.

**Waiting for a supplier**

| The supplier is asked      | Do this                                                                                                                                                                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every second or faster     | One Activity that asks in a loop                                                                                                                                                                                                                                 |
| Less often                 | One Activity that asks once. "Not ready" is an `ApplicationFailure` of the category `BENIGN`, and the retry policy, with a coefficient of 1, is the pause. `scheduleToCloseTimeout` lies behind the business deadline, at which the Activity answers `timed_out` |
| Never, because it calls us | The Workflow waits for a Signal, with a timer for its deadline                                                                                                                                                                                                   |

A loop of timer and Activity in the Workflow [is avoided](https://docs.temporal.io/design-patterns/polling): each round adds about ten events to the history and does nothing. An Activity that waits in a loop for minutes holds a slot that paid work needs.

**Task queue and capacity**

- One task queue for each Worker role. Another one is added only for work that needs other machines, secrets or limits, not to give some work the right of way.
- The right of way is Temporal's own [priority](https://docs.temporal.io/develop/task-queue-priority-fairness): 1 for reconciliation, 2 for the steps of begun processes, 3 for the first step of a new one. The fairness key is an id of the account that names nobody.

**Schedule**

- Only a reconciliation that asks Temporal about its executions is a Temporal Schedule. All other periodic work is a CronJob ([decision 0015](../../../docs/decisions/0015-background-work-mechanisms.md#decision)).

## The table that a design brings

A new process, or one that changes its steps, is designed with this table, one row for each step. A step whose third column is empty belongs to its neighbor.

| Step | Its one effect | What is lost or done twice if it were joined with the next | How a repetition knows | What it answers |
| ---- | -------------- | ---------------------------------------------------------- | ---------------------- | --------------- |

## Proof

- Losing the Worker during each step that has an effect, and a try that is replaced while it still runs: the effect happens once.
- Each deadline, each refusal, and a step whose tries are used up: the work ends as its requirements say.
- A recorded history of every Workflow replays, or the change is declared incompatible and running executions stay on their version.
