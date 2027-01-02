# Performance and capacity

**Type:** system requirements. **Owns:** the load Storyhand is designed for, what that load means for each kind of work, how the system grows to carry it, and the bounds on work and resources that hold across its units. **Does not own:** spending limits and allowances ([financial integrity](financial-integrity.md)), the waiting experience promised to participants ([responsiveness](../product/policies/responsiveness.md)), the bounds of a single unit (that unit's requirements), or how much each part carries today ([capacity](../architecture/capacity.md)).

## Purpose

Keep the work any one participant, story, process or local environment can demand bounded, so that shared capacity, the authoritative store and the developer's workstation are never exhausted; name the load the system is designed for and how the system grows to carry it; and claim no capacity that has not been measured.

## Required behavior

### Design load

A road intersection is specified for the most cars an hour it must carry, and works for every number below that, down to none. Storyhand is specified the same way.

- **Objective:** the system carries this load: 50,000 accounts, 5,000 people active at the same time, and a burst on one shared thing of ten times its usual rate, such as a popular template, a public collection or a restart of every process. (not built)
- **The same system serves every load from none up to the design load.** A design is judged against the design load, never against today's number of users, and it needs no other architecture at either end.
- **More processes carry more load.** Reaching the design load shall take more instances and larger stores, not a change of code. No unit is designed as if it were the only process of its kind. (not built)
- **The design load is stated for each kind of work.** A limit is judged against its row below, never against the number of accounts. The rows follow from the objective by the stated reckoning, and change when a measurement of real use says otherwise. (not built)

| Kind of work | At the design load | Reckoned from |
| --- | --- | --- |
| People active at the same time | 5,000 | The objective |
| Story pages open and kept up to date | 7,500 | One and a half pages for each active person: a second tab or device |
| Pages opened | 350 a second | Four pages a minute for each active person |
| Stories being written at the same moment | 500 | One active person in ten waits for a passage |
| Passages begun | 10 a second | A passage takes about a minute |
| Pictures being made at the same moment | 100 | One passage in five that is being written gets pictures |
| Changes of money | 650 a second | A model call every three seconds for each story being written, four changes for each call |
| Payments begun, changed or ended | 1 a second; 10 a second for a minute | A tenth of all accounts pay within the same two hours; the burst |
| Sign-ins | 5 a second; 50 a second for a minute | Each active person once in a quarter of an hour; the burst |
| Pages that come back after a restart | All open pages within 10 seconds | A restart of every process |

### Growing with the load

A shop with more customers opens another till. It does not make one cashier faster.

- **Every kind of process is a unit that is added and removed.** Its requirements state what one unit carries and which measure says that it is full. The size of a running unit does not follow the load.
- **What the system carries is what one unit carries, times the units that run.** The limit of one unit is never given as the capacity of the system, and a limit that counts within one process says so.
- **A part that is not multiplied has a stated ceiling and a budget.** The authoritative store and every other part that all units share state how much they carry. What all units together may take from it is added up at the largest number of units, and stays below that ceiling. (not built)
- **Units are added and removed without a person, between a floor and a ceiling.** The floor is at least two units of every kind that answers people, so that the loss of one is not an outage. The ceiling is what the shared parts and the money allow. (not built)
- **A burst is carried by the units that run when it arrives.** Adding a unit takes time, so the units that run keep room for the ordinary load to grow for as long as that takes. What is beyond that room is refused or waits, and nothing is lost.
- **Removing a unit loses no work and starts no burst.** Its work is finished or handed on before it goes, and the people it served come back spread over time.
- **The limits of outside providers are part of the capacity.** The system knows how much each provider accepts, stays below it, and waits instead of failing when a provider refuses for load. (not built)
- **Every part that limits load is listed in one place,** with what one unit carries, how it grows and what the design load asks of it: the [capacity view](../architecture/capacity.md). A new limit is added there in the change that brings it.
- **Beyond the design load the system refuses or slows down work and loses nothing.** Being slower there is not a defect; a wrong, lost or twice charged result always is.
- **The design load is a target, not a proof.** It is met only when a measurement under that load shows it.

### Admission and bounds

- **Expensive work is limited per account and per network origin.** Creating a story and every command that starts Storyteller work are rate-limited by account and by network origin before any work is admitted. A refused request starts no work.
- **Submitted input is size-bounded.** Every submitted text and payload has a size limit, checked before work is admitted.
- **Capacity admission counts every consumer of the authoritative store.** Admitting a deployment or a change in sizing counts every application process's connections, durable execution's own stores, independent sessions, migrations, reconnects and the overlap of old and new versions during rollout.
- **Local environments keep the workstation's headroom.** An operation that adds resident services or load to a workstation is admitted only when the workstation keeps its memory and disk headroom. It refuses when capacity is insufficient or cannot be read, and it never evicts or shrinks another checkout's resources.
- **Capacity is claimed only from measurement.** No environment, preset or sizing is described as having a capacity, or as leak-free, until it has been measured under a stated workload. An admission threshold is a floor, not a capacity certificate.
- **A claimed capacity names its proof.** Wherever a page or a requirement says that a part carries so much, it names the runs that anybody can repeat to show it: the command, the workload and what the run does not cover. A number without such a run is called a setting or an estimate, never a capacity, and the design load counts as met only by runs that are named.

## Invariants

- **Work is bounded by construction.** History is read in pages, every process holds a bounded connection pool, and concurrent Storyteller work is bounded. No request is served by an unbounded read or an unbounded fan-out of model calls.
- **Telemetry cannot exhaust resources.** Every telemetry queue and exporter is bounded in size and time, telemetry services run under memory ceilings, and local telemetry is activated only with enough free disk ([observability and operability](observability-and-operability.md#invariants) owns why its loss is harmless).

## Bounds

- **Limit:** the per-account and per-origin rates on story creation and expensive commands, and the submitted-size caps. The values are policy, kept in the source of the units that enforce them.

- **Objective:** a unit that was added takes load within two minutes of the moment the load asked for it. (not built)
- **Objective:** at the ordinary load no kind of unit is filled beyond two thirds, with one unit of its kind lost. (not built)

> **Needs clarification:** objectives for how long the first passage of a new story and an ordinary next passage may take. The product leaves the same question open in [responsiveness](../product/policies/responsiveness.md#required-behavior).

> **Decided, not built:** capacity is shared fairly between people ([Story Play](../../packages/domain/story-play/REQUIREMENTS.md#defects-to-fix)).

> **Needs clarification:** whether one busy story may delay the other stories of the same person, or control operations such as cancellation.

## Not required

- Changing the size of a running unit to follow the load.
- Growing by itself beyond the ceiling, or in a local environment.
- Production capacity certification.
- Quantitative objectives for check duration or local resource use of the engineering system ([engineering environment](engineering-environment.md#bounds)).
