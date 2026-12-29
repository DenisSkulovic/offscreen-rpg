# infra/monitoring requirements

- **ID prefix:** `REC`
- **Kind:** infrastructure unit
- **Owns:** recording what the developer's own computer did (its memory, programs, containers and the Pods of the local cluster), reading, reporting and exporting those records, the records that commands of the repository leave of themselves, and installing the recorder.
- **Does not own:** what the applications report ([development observability](../platform/observability/dev/REQUIREMENTS.md), [release observability](../kubernetes/platform/observability/REQUIREMENTS.md)), preparing the computer ([infra/host](../host/README.md)), creating the local cluster ([infra/kind](../kind/REQUIREMENTS.md)), or how to use the reports ([guide](../../docs/guides/workstation-monitoring.md)).

## Purpose

This unit records, all the time, what used the developer's computer, so that a slow hour or a crash can be explained afterwards.
It is Netdata for the common measurements and a small companion in Python, here called the recorder, for what Netdata cannot tell; the two together are the monitor.
Consumers: the developer, coding agents, and the commands [`stack`](../../scripts/repo-tools/stack.mjs) and [`verify`](../verification/verify.mjs), which record themselves.

## Promises

- **REC-P1** **What happened on this computer can be looked up later.** Its memory several times a second, its programs and its containers are recorded, whether or not Storyhand runs. The records stay until they reach a fixed age or size. Four gaps are left: while Docker is slow to answer, nothing else is recorded; after a crash the recorder does not start again by itself; a report does not list the biggest users of memory; and nothing is seen inside the containers of a local Kubernetes cluster.
  For: [find what used your workstation's resources](../../docs/guides/workstation-monitoring.md), [runtime evidence](../../.agents/rules/runtime-evidence.md).
- **REC-P2** **What was not seen is never made up.** A gap, a refusal or a stale value is kept as what it is, never as zero and never as a guess. That a report also names the time when the recorder was off is not built yet.
  For: [honest observations](../../docs/system/observability-and-operability.md#invariants), [status tells the truth](../../docs/system/observability-and-operability.md#operator-control).
- **REC-P3** **A figure means what its name says.** It belongs to one program, container or computer, has a unit and a time, and is never added to another that already contains it.
  For: [measured usage, limits and estimates are distinguished](../../docs/system/observability-and-operability.md#operator-control), [reading a report](../../docs/guides/workstation-monitoring.md#steps).
- **REC-P4** **Nothing private is kept or given away.** The records hold no command line, no setting, no password and no content of an application. There is one exception: a raw log of processes, which holds command lines, may be kept once the developer has agreed to it explicitly; it is never exported. An export goes only where the developer says. That a field which the export does not know is left out of it is not built yet.
  For: [no private content in ordinary telemetry](../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).
- **REC-P5** **It only watches, and only this computer.** It changes no container, cluster or setting of the computer, looks at the local Docker and the local cluster alone, and installs or starts nothing unless told to.
  For: [an explicit target, and only what it owns](../../docs/system/observability-and-operability.md#infrastructure-lifecycle), [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).
- **REC-P6** **It is never in the way.** It uses little of the computer, a program that does not answer does not stop it, and no other command fails because of it. How much it uses is not measured yet, such a program still holds it up for seconds, and with a full disk it stops instead of keeping the most important.
  For: [telemetry cannot exhaust resources](../../docs/system/performance-and-capacity.md#invariants), [telemetry never changes an outcome](../../docs/system/observability-and-operability.md#invariants).
- **REC-P7** **What a command did stands beside what the computer did.** The two commands that record themselves, `stack` and `verify`, leave their name, their times and how they ended. They do so today, but no report shows it yet.
  For: [branch names of issues](../../.agents/rules/git-lifecycle.md), [`verify`](../verification/verify.mjs), [`stack`](../../scripts/repo-tools/stack.mjs).

## Interface

### Offers

| Name                                                             | Kind     | Statements                     |
| ---------------------------------------------------------------- | -------- | ------------------------------ |
| `pnpm infra:monitor:status`                                      | command  | REC-23, REC-27                 |
| `pnpm infra:monitor:report`                                      | command  | REC-22 to REC-27, REC-61       |
| `pnpm infra:monitor:export`                                      | command  | REC-23, REC-55, REC-56, REC-60 |
| `install.sh`                                                     | command  | REC-45 to REC-49               |
| The service `offscreen-monitor@<user>`                           | service  | REC-1 to REC-7, REC-62         |
| Netdata's page at `http://127.0.0.1:19999`                       | page     | REC-18, REC-58                 |
| The format of a record, version 1, in [`records.py`](records.py) | format   | REC-8                          |
| `runTrackedEntrypoint`, in [its file](operation-entrypoint.ts)   | function | REC-28 to REC-32               |

### Errors

| Error                                                                                 | Means                                                     | What changed                    | Statements                     |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------- | ------------------------------ |
| `BLOCKED: <reason>` from `install.sh`                                                 | Something is missing, or something foreign is in the way  | Nothing, when the check says it | REC-46, REC-48                 |
| Exit status 2 and a sentence from `report` or `export`                                | The time range, the place or the content is refused       | Nothing                         | REC-55, REC-56, REC-60, REC-61 |
| `not_installed`, `stopped` or `gap` from `status`                                     | The recorder is missing, never wrote, or has been silent  | Nothing                         | REC-27                         |
| A record of coverage with `daemon_absent`, `timeout`, `denied`, `unreadable`, `stale` | Docker or the cluster gave no usable answer in this round | No figure of the round is kept  | REC-20, REC-21, REC-39, REC-41 |

### Configuration

| Setting                                                                               | Required | Checked by                                       | Statements     |
| ------------------------------------------------------------------------------------- | -------- | ------------------------------------------------ | -------------- |
| `installationId`, `stateRoot` in the installed file of the user                       | Yes      | The recorder, at its start                       | REC-8, REC-49  |
| `dockerContext`, `kubeconfigPath` there; `install.sh` takes them from its environment | No       | The recorder, before each use                    | REC-6, REC-38  |
| `enableRuntimeExtension` there: whether Docker and the cluster are looked at          | No       | Nothing                                          | REC-6          |
| `enableOptionalPss` there: whether proportional memory is measured                    | No       | Nothing                                          | REC-24, REC-35 |
| `memAvailableSuspendBytes` there                                                      | No       | Nothing                                          | REC-35         |
| `atopSensitiveArgvConsent`, `atopInstalled` there                                     | No       | Nothing                                          | REC-54         |
| `OFFSCREEN_MONITOR_STATE_ROOT`                                                        | No       | The reading commands, by looking there           | REC-23, REC-31 |
| `OFFSCREEN_MONITOR_DISABLED`                                                          | No       | Nothing                                          | REC-31         |
| `OFFSCREEN_MONITOR_OPERATION_ID`, which a command sets for those it starts            | No       | [`operation-event.ts`](operation-event.ts)       | REC-28         |
| `OFFSCREEN_MONITOR_INSTALLATION_ID`, for the records of commands                      | No       | Nothing                                          | REC-8          |
| `OFFSCREEN_MONITOR_CHANGE_ID`, `OFFSCREEN_CHANGE_ID`                                  | No       | [`operation-identity.ts`](operation-identity.ts) | REC-28         |

## Required behavior

### What is recorded

- **REC-1** While the recorder runs, it samples the memory of the computer several times in each second, on a fixed grid of moments.
  It records of each second, called a window, the lowest, the highest, the sum and the number of its samples. (for REC-P1)
- **REC-2** Each moment of the grid is decided once.
  One that is visited late or cannot be read is recorded as missed; no sample is made up, caught up or moved to another moment. (for REC-P2)
- **REC-3** An incomplete window, the open one at a stop included, is recorded with the reason.
  Windows that were skipped whole give one record that names the missing interval and claims no cause. (for REC-P2)
- **REC-4** At each round, the recorder keeps the memory and the kind of every program that it may read, and counts those that refused, had ended or were not seen. (for REC-P1, REC-P2)
- **REC-5** The recorder adds only what Netdata cannot give: memory within a second, which program is which, containers and Pods, operations, and coverage. (inspection)
  Without it, the computer would pay twice for the same measurement. (for REC-P6)
- **REC-6** Where a Docker context and a kubeconfig are set, the recorder keeps memory, processor use, starts and restarts of the local containers, and the Pods, events and control groups of the local cluster. (not built: the control groups) (for REC-P1)
- **REC-7** After a restart of the recorder or of the Linux distribution, recording goes on and the earlier records are still there. (not built: after an end without a stop, such as a crash) (for REC-P1)

### What a figure means

- **REC-8** Every record, stored or exported, has the versioned format: its kind, the session of its writer, its source, its scope (installation, boot and runtime), wall time and monotonic time taken together, and its number in its stream.
  Its figures name their units. (for REC-P3)
- **REC-9** Intervals are measured in monotonic time; wall time is the common line between programs, and a jump of it is recorded.
  A reboot or a break of the clock separates what was recorded before it from what came after. (not built: a break of the clock is only marked) (for REC-P3)
- **REC-10** A program is identified by scope, PID and start time, a container by its daemon and full ID, a Pod by cluster, namespace and UID, and a restart by the container's full ID and start time.
  Each observation also names what it is part of; none is joined on a name or reused PID alone. (for REC-P3)
- **REC-11** Figures of which one contains the other are never added: a control group and its children, a node and its Pods, resident memory and cache, Linux under WSL and Windows.
  Usage, working set, resident and proportional memory stay separate measures, and Linux's `MemTotal` is not called the computer's memory. (for REC-P3)
- **REC-12** Minutes and hours keep the lowest, the highest, the sum, the number, the expected number and the coverage.
  A partial one says so, and an empty one is not written.
  A mean comes from sums and numbers, never from other means. (for REC-P3)
- **REC-13** A figure over a time range counts each sample once and takes the finest records that do not overlap.
  Records that contradict each other are reported as incomplete coverage, never counted twice or dropped in silence. (for REC-P2, REC-P3)
- **REC-14** The highest sample is called an observed maximum.
  A high-water mark of the kernel is named as such, with its scope, and is never reset. (not built: where the kernel gives no such mark, the highest sample is recorded as if it were one) (for REC-P3)
- **REC-15** Growing counters, single events and current values are separate evidence.
  When a counter falls or its owner is new, that is reported as a reset, never as a negative rate. (not built: a current value that falls, such as the pressure on the processor, is reported as a reset too) (for REC-P3)

### What was not seen

- **REC-16** Missing, unreadable, too late, unsupported, stale and absent are different answers.
  None of them becomes a zero, is filled in from its neighbours, or is given a precision or a past that was not observed. (not built: a process without a program file, such as one of the kernel, counts as ended) (for REC-P2)
- **REC-17** A suspended computer, a changed clock, a Docker that is gone, a program or a cluster that refuses access, a failed sampler and a full disk each appear in the records as a gap or as unknown. (not built: the full disk) (for REC-P2)
- **REC-18** Netdata's rates are called averages of an interval, not maxima.
  Where Netdata does not state the number of samples or the coverage, they are reported as not available. (inspection) (for REC-P2, REC-P3)
- **REC-19** Figures of the cluster keep the time that their source gave them, and one that is old or was repeated is reported as such. (not built: in a report) (for REC-P2)
- **REC-20** When the control groups cannot be matched to containers, the summary figures are kept and the gap is recorded. (inspection) (for REC-P2)
- **REC-21** While the recorder runs, it writes its heartbeat and its state at their cadence, whatever its samplers do. (not built: both wait for a sampler that is slow, and the state ends after some thousand gaps)
  Without it, silence would not show that the recorder itself is in trouble. (for REC-P2)

### Reading it back

- **REC-22** A report names, for each source, the parts of its time range without evidence, among them the time when the recorder was off, and an unfinished last line. (not built) (for REC-P2)
- **REC-73** An unfinished last line, as a crash leaves it, does not hinder the reading of the lines before it.
  Without it, the records of the hour of the crash would be lost. (for REC-P1)
- **REC-23** The three reading commands read the installed records of the user, whichever checkout they start from. (inspection)
  Without it, a new checkout would seem to have no history. (for REC-P1)
- **REC-24** A report names the peaks of memory with their exact scope and the biggest users of each layer: programs, containers, Pods and control groups. (not built: the users, except by proportional memory) (for REC-P1)
- **REC-25** A report lists the operations of its time range, also those that overlap or never ended, with their times and results. (not built) (for REC-P7)
- **REC-26** A report says that things which happened together did not therefore cause each other, and names no cause. (not built: in its plain form, which people read) (for REC-P2)
- **REC-27** The status tells how old the last heartbeat is, whether Netdata answers, which streams are empty, and the oldest and newest records. (not built: the last, in its plain form)
  Without it, a reader would trust a report about a time that nobody recorded. (for REC-P2)

### Commands that record themselves

- **REC-28** A command that takes part records its start: its name, process and checkout, the operation it runs in, and the commit and the issue where they are known. (not built: the commit, and the issue from the branch) (for REC-P7)
- **REC-29** An operation ends once, with its result: success, failure, refused or cancelled.
  One that throws has failed, and its error reaches the caller unchanged. (for REC-P6, REC-P7)
- **REC-30** An operation can hold phases, each a span of its own with its own result. (no reason found)
- **REC-31** When the recorder is absent, switched off or cannot be written to, the command runs and ends exactly as it would without it. (for REC-P6)
- **REC-32** A name that looks like a secret or is no short label is not written, and nothing is recorded of the operation or phase that bears it. (for REC-P4)

### Storing it

- **REC-33** A stream is only added to and has one writer; a second one is refused.
  Without it, two writers would mix their lines, and neither could be read. (for REC-P1)
- **REC-34** Cleaning up removes only finished files of the recorder's own.
  It never removes one that is being written, a link, a file outside its folder, Netdata's data or anything else. (not built: the reading commands also clean, and do not know what is being written) (for REC-P1, REC-P5)
- **REC-35** When memory runs low, the recorder suspends its optional samplers and says so.
  It changes no guard of the computer and nothing in the cluster. (for REC-P5, REC-P6)
- **REC-36** When storage stays over its limit or the disk is nearly full, the recorder suspends its optional samplers and goes on writing health and coverage. (not built) (for REC-P2, REC-P6)

### Which Docker and which cluster

- **REC-37** Every round finds out the endpoint of the configured Docker context anew.
  It accepts only a local Unix socket at an absolute, normalized path, and notes that socket's device, inode and change time. (for REC-P5)
- **REC-38** An endpoint of another kind or a malformed answer is recorded as unreadable, and a missing socket as an absent daemon.
  No other context or endpoint is tried. (for REC-P2, REC-P5)
- **REC-39** Every command of a round names that endpoint, and none receives the Docker settings of the environment.
  Without it, a setting of the shell could point the recorder at another computer. (for REC-P5)
- **REC-40** No command about containers runs before the daemon has given a valid identity.
  Its evidence is kept under the context and that identity, so that two daemons never share a scope. (for REC-P3)
- **REC-41** Before the evidence of a round counts, the daemon's identity and the socket are checked again.
  When either changed, the whole round is dropped, a gap is recorded and nothing is tried again. (for REC-P3)
- **REC-42** The nodes of the cluster are accepted only as exactly the expected ones, one control plane and one worker: each running, with its own full ID, the cluster's label, the role that is part of its name, and the control plane's API on the expected loopback address.
  Otherwise neither the cluster nor its control groups are asked. (for REC-P5)
- **REC-43** A command runs inside a node only while the daemon and every node have the identities that were verified at the start.
  It addresses the node by its full ID, never by name. (for REC-P5)
- **REC-44** Docker and the cluster are only read, and the cluster only through its own local context: never the current one, nor staging or production. (for REC-P5)
- **REC-72** The recorder and its installer restart neither WSL nor Docker and leave `.wslconfig` alone. (inspection)
  Without it, the work that is running on the computer would be cut off. (for REC-P5)

### Installing it

- **REC-45** The plan shows what would be installed and changes nothing. (for REC-P5)
- **REC-46** Installing needs an explicit confirmation, and starting the service is asked for separately. (for REC-P5)
- **REC-47** Installing the same again changes nothing and keeps the identity of the installation.
  With another identity, the records before and after would belong to two computers. (for REC-P1, REC-P5)
- **REC-48** The installer refuses when something that is not its own is in the way: a file, a link, a unit, a configuration or a listener on Netdata's port. (not built: the configuration of the recorder)
  Only an explicit option replaces a foreign configuration of Netdata, after a copy of it was made. (for REC-P5)
- **REC-49** The installed configuration holds paths and identities, never the content of a credential. (inspection) (for REC-P4)

### Asking other programs

These hold for every command that asks Docker, the cluster or its control groups.

- **REC-50** Such a command runs from its list of arguments without a shell, in a session of its own, with empty input unless the caller gives some. (for REC-P5, REC-P6)
- **REC-51** Such a command succeeds only when exit status 0, the end of both outputs and the size of the output were all observed before its deadline.
  The output of any other command is neither read nor kept; the record says only which kind of failure it was. (for REC-P2)
- **REC-52** However such a command ends, its process group is killed, its pipes are closed and it is collected within a short time.
  The group is signalled only while the command is not collected yet, so that no stranger is hit. (for REC-P5, REC-P6)
- **REC-53** While a killed command is not collected, no other starts.
  If its group could not be signalled, the result is dropped, the group is never signalled again, and Docker and the cluster are not asked again in this session. (for REC-P6)

## Services

None: the unit holds a recorder in Python, a shell installer and a few functions that commands import; it has no server-side logic of the product.

## Folders

None: the unit has no `src/`; the [README](README.md) says what each file is for.

## Owned data

`<state>` is `~/.local/state/offscreen-monitor`.

| Data                                                                      | Kept until                                 | Erased by               | Statements       |
| ------------------------------------------------------------------------- | ------------------------------------------ | ----------------------- | ---------------- |
| The streams of the recorder in `<state>`                                  | The size or the age that each stream has   | The recorder            | REC-34, REC-59   |
| One file for each event of an operation in `<state>`                      | Today without an end; the target is REC-59 | The recorder, not built | REC-57, REC-59   |
| Netdata's database                                                        | The size and the age in its configuration  | Netdata                 | REC-34           |
| The installed programs and configuration, and what was found at the start | The developer removes them                 | The developer, by hand  | REC-47 to REC-49 |
| An export                                                                 | The developer removes it                   | The developer, by hand  | REC-55, REC-56   |

## Invariants

- **REC-54** No record holds a command line, arguments, environment, working directory, request log, credential or application data.
  The one exception is a raw log of processes: it is kept only after the developer agreed explicitly, and is never exported. (for REC-P4)
- **REC-63** No record holds a Docker endpoint, or what a command answered in raw form: its errors, its output, or a full description of a context, daemon or container. (for REC-P4)
- **REC-55** An export holds only known fields of known records, with no secret and no arguments. (not built: a field that it does not know is copied) (for REC-P4)
- **REC-56** An export is written whole or not at all, and only to a new folder that the caller names, which Git does not track. (not built: in another repository than that of the command) (for REC-P2, REC-P4)
- **REC-57** Only the developer can read the folder of the records and the files in it. (for REC-P4)
- **REC-64** The recorder runs as the developer and gets no further right: not root, not the Docker socket, no privileged container and nothing installed in the cluster. (inspection) (for REC-P5)
- **REC-58** Netdata's page answers on this computer alone, and Netdata sends nothing out: no cloud, no streaming and no statistics to its maker. (inspection) (for REC-P4)
- **REC-65** Recording needs no application, cluster, Node or pnpm build and no store of metrics elsewhere, and the monitor brings no Grafana, Prometheus or OpenTelemetry of its own. (inspection)
  Without it, the evidence would end with the environment that caused the trouble. (for REC-P1)
- **REC-62** When Docker, the cluster or a command fails, the recording of the computer goes on meanwhile.
  Each round that is refused gives a gap, and none is tried again faster than its cadence. (not built: while an answer is awaited, nothing is recorded) (for REC-P2, REC-P6)

## Bounds

- **REC-66** **Objective:** against a comparable idle computer, Netdata and the recorder together take a median of 1% and a 95th percentile of 5% of one processor core, and 300 MiB of private memory, at most. (demonstration) (not built: nobody measures it) (for REC-P6)
- **REC-67** When the monitor takes more than that, the measured cost is reported and it openly samples less, keeping the fast memory samples and the failures where it can. (demonstration) (not built) (for REC-P6)
- **REC-59** **Objective:** all records together stay within the configured size: a stream over its size or age loses its oldest finished files. (not built: for the files of operations and for old health records) (for REC-P6)
- **REC-60** **Limit:** an export has at most 100 MiB.
  A larger one is refused, not cut, and the caller narrows the time range. (for REC-P2, REC-P6)
- **REC-61** **Limit:** a report or an export covers at most 90 days. (for REC-P6)
- **REC-68** **Limit:** a command that asks another program has one deadline in monotonic time for its input, its output and its end.
  Whatever is seen after it counts as too late. (for REC-P6)
- **REC-69** **Limit:** such a command keeps at most a fixed amount of both outputs together, counted while reading, and never writes them to disk. (for REC-P4, REC-P6)

| Policy value                                               | Value                                                          | Serves         |
| ---------------------------------------------------------- | -------------------------------------------------------------- | -------------- |
| The grid of moments, and the largest record                | [`records.py`](records.py)                                     | REC-1, REC-21  |
| The cadence of each sampler, and what counts as low memory | [`collector.py`](collector.py), [`processes.py`](processes.py) | REC-4, REC-35  |
| Size and age of each stream, and the size of a file        | [`storage.py`](storage.py)                                     | REC-59         |
| The deadline and the output of a command                   | [`runtime.py`](runtime.py)                                     | REC-68, REC-69 |
| The one cluster that is watched                            | `RELEASE_KUBE_CONTEXT` in [`runtime.py`](runtime.py)           | REC-42, REC-44 |
| What Netdata keeps and where it listens                    | [`netdata.conf`](config/netdata.conf)                          | REC-58, REC-59 |

## Best effort

- **REC-70** A sampler never runs twice at the same time, and a round that it missed is skipped, not caught up.
  Without it, a slow computer would get more work the slower it is. (for REC-P6)
- **REC-71** What is shorter than the time between two samples can be missed; each window states the longest time between its samples. (for REC-P2)

## Concerns

| Concern                   | Answer                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------- |
| Authorization             | REC-57, REC-64; only the user root can install.                                    |
| Untrusted input           | REC-32, REC-37, REC-38, REC-42, REC-51                                             |
| Secrets and personal data | REC-32, REC-49, REC-54, REC-55, REC-63                                             |
| Concurrent calls          | REC-33, REC-34, REC-70                                                             |
| Repetition and retry      | REC-41, REC-47, REC-62                                                             |
| A dependency fails        | REC-31, REC-38, REC-53, REC-62                                                     |
| Atomicity                 | REC-41, REC-56; a record is one line, and the last one may be unfinished (REC-22). |
| Retention and erasure     | REC-34, REC-59                                                                     |
| Telemetry                 | REC-21, REC-27                                                                     |
| Paid or external calls    | None: everything that is asked runs on this computer.                              |

## Not required

- Measurements of Windows itself, or programs of our own inside the kernel.
- Another database for measurements, or a page of our own to show them: Netdata has both.
- Saying what caused a problem, or ranking causes.
- A run on a real computer before a change of the source is accepted.
- An exact length of history: Netdata treats its limits as soft.
- A limit on a program inside a node of the cluster: ending the local Docker command does not prove that the program it started there has ended.
- Proof of who the daemon or the cluster is: a local socket, an identity that the daemon states itself and the labels of its nodes do not show that it does not pass everything on, and a local Docker command does not authenticate the cluster's API.
- Observing a cluster from inside: [release observability](../kubernetes/platform/observability/REQUIREMENTS.md) does it, and may stand beside this unit.

## Open questions

### Defects to fix

The target is settled; only the way there is open, and the tech lead decides it.

- **REC-7:** a recorder that ends without a stop leaves the locks of its streams behind, and every later start is refused because of them. After a crash or a power cut nothing is recorded as long as the files `.writer-*.lock` are there, and nothing removes them.
- **REC-17, REC-36:** nothing watches the free disk, and no sampler is suspended for lack of it. When the stream of events cannot be written, the attempt to record this gap fails in the same way and repeats itself until the recorder crashes. The defect above then keeps it from starting again.
- **REC-22:** a report over two stretches of recording with fifty minutes of nothing between them says that its range is complete. It passes over an unfinished last line and names no gap of Docker or the cluster.
- **REC-24:** the report looks for fields that no record has (`rssBytes`, `container.memoryBytes`, `pod.memoryBytes`), so its lists of programs, containers, Pods and control groups are always empty.
- **REC-19:** for the same cause the report never finds an old or repeated figure of the cluster, though the records mark them.
- **REC-25:** operations are written to files whose names neither the report nor the export reads. Read from another file, they would still lack their result, and a failed one would look unfinished, because the two sides use different fields.
- **REC-28:** both commands that take part leave out the commit and the branch, so the issue is known only when the environment names it, against the [Git lifecycle](../../.agents/rules/git-lifecycle.md).
- **REC-59:** nothing counts or removes the files of operations. Old health records also stay as long as there is one younger event.
- **REC-34:** `status`, `report` and `export` clean up too, and treat no file as being written. After a long pause of the computer they can delete the file that the recorder has open.
- **REC-6:** nothing puts `offscreen-cgroup-probe.sh` into the nodes of the cluster, so every question about control groups fails and is recorded as a gap.
- **REC-21, REC-62:** the recorder does one thing after the other. While it waits for Docker or the cluster, up to 2.5 seconds for each command and several commands for each container, it takes no sample and writes no heartbeat. With a simulated sampler of 20 seconds, 36 of 1,501 samples and 15 of 60 heartbeats were left of five minutes.
- **REC-26, REC-27:** the note about causes, and the oldest and newest records, stand only in the JSON form. The commands of `package.json` cannot give it: they refuse `--json`, which the program takes only before the word `status` or `report`.
- **REC-48:** the installer writes over a file `/etc/offscreen-monitor/<user>.json` without looking whose it is.
- **REC-56:** the export asks only the repository that its own program lies in. A folder inside another repository is accepted, tracked or not.
- **REC-9:** a jump of the clock is written into a record, and nothing that reads the records treats what follows as separate.
- **REC-21:** the state repeats every gap since the start. After some thousand it exceeds the largest record and is no longer written.
- **REC-15:** the pressure values of the computer go up and down by nature, and each fall is recorded as the reset of a counter.
- **REC-14:** without `memory.peak` of the kernel, the highest sample is stored under `lifetimePeakBytes`.
- **REC-16:** a process without a program file is counted as ended although it runs.
- **REC-66:** to learn the name of a program, the recorder reads the whole program file of every process every five seconds, where it needs only the name that the link holds.
- **REC-55:** the export removes what is forbidden instead of keeping what is known, so a new field of a record goes out unseen. It also calls the recorder's own sources, such as `runtime.docker`, unknown.
- **Defect:** the home-made recorder is not installed on the computer it was made for, so nothing records a freeze. It would also slow that computer down, because it reads the whole file of every running program, and it cannot see the containers of Docker Desktop. Target, decided by the owner: Netdata replaces it and keeps the history of memory, programs and containers; the recorder goes once Netdata has recorded a day, and installing it needs the owner's yes. Decides: the tech lead, when. Waits: REC-P1, REC-P4, REC-P5, REC-P6, REC-66 ([#325](https://github.com/DenisSkulovic/offscreen-rpg/issues/325)).

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** which cluster is watched from now on? The recorder accepts only `offscreen-release`; the [local cluster](../kind/REQUIREMENTS.md) is now called `storyhand-local`, so nothing of it would be seen. Recommended: the new one, when the old one goes. Decides: the tech lead. Waits: REC-6, REC-42.
- **Needs clarification:** how much does the monitor take on a working computer? One measured hour answers it, best after the defect of REC-66. Decides: the tech lead. Waits: REC-66, REC-67.
- **Needs clarification:** which command needs phases? The [capability list](../verification/CAPABILITIES.md) asks for them, and no command uses them. Decides: the tech lead. Waits: REC-30.
