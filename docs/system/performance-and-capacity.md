# Performance and capacity

**Type:** system requirements. **Owns:** the load Storyhand is designed for, and the bounds on work and resources that hold across its units. **Does not own:** spending limits and allowances ([financial integrity](financial-integrity.md)), the waiting experience promised to participants ([responsiveness](../product/policies/responsiveness.md)), or the bounds of a single unit (that unit's requirements).

## Purpose

Keep the work any one participant, story, process or local environment can demand bounded, so that shared capacity, the authoritative store and the developer's workstation are never exhausted; name the load the system is designed for; and claim no capacity that has not been measured.

## Required behavior

### Design load

A road intersection is specified for the most cars an hour it must carry, and works for every number below that, down to none. Storyhand is specified the same way.

- **Objective:** the system carries this load: 50,000 accounts, 5,000 people active at the same time, and a burst of ten times the usual rate on one shared thing, such as a popular template, a public collection or a restart of every process. (not built)
- **The same system serves every load from none up to the design load.** A design is judged against the design load, never against today's number of users, and it needs no other architecture at either end.
- **More processes carry more load.** Reaching the design load takes more instances and larger stores, not a change of code: no unit assumes that it is the only process of its kind.
- **Beyond the design load the system refuses or slows down work and loses nothing.** Being slower there is not a defect; a wrong, lost or twice charged result always is.
- **The design load is a target, not a proof.** It is met only when a measurement under that load shows it.

### Admission and bounds

- **Expensive work is limited per account and per network origin.** Creating a story and every command that starts Storyteller work are rate-limited by account and by network origin before any work is admitted. A refused request starts no work.
- **Submitted input is size-bounded.** Every submitted text and payload has a size limit, checked before work is admitted.
- **Capacity admission counts every consumer of the authoritative store.** Admitting a deployment or a change in sizing counts every application process's connections, durable execution's own stores, independent sessions, migrations, reconnects and the overlap of old and new versions during rollout.
- **Local environments keep the workstation's headroom.** An operation that adds resident services or load to a workstation is admitted only when the workstation keeps its memory and disk headroom. It refuses when capacity is insufficient or cannot be read, and it never evicts or shrinks another checkout's resources.
- **Capacity is claimed only from measurement.** No environment, preset or sizing is described as having a capacity, or as leak-free, until it has been measured under a stated workload. An admission threshold is a floor, not a capacity certificate.

## Invariants

- **Work is bounded by construction.** History is read in pages, every process holds a bounded connection pool, and concurrent Storyteller work is bounded. No request is served by an unbounded read or an unbounded fan-out of model calls.
- **Telemetry cannot exhaust resources.** Every telemetry queue and exporter is bounded in size and time, telemetry services run under memory ceilings, and local telemetry is activated only with enough free disk ([observability and operability](observability-and-operability.md#invariants) owns why its loss is harmless).

## Bounds

- **Limit:** the per-account and per-origin rates on story creation and expensive commands, and the submitted-size caps. The values are policy, kept in the source of the units that enforce them.
- **Limit (current):** at most one possibly sent provider attempt per lane. While one is unresolved, every account on that lane waits for it, so the design load is not met. [Financial integrity](financial-integrity.md) owns the rule and its successor, bounded concurrent funded execution.

> **Needs clarification:** objectives for how long the first passage of a new story and an ordinary next passage may take. The product leaves the same question open in [responsiveness](../product/policies/responsiveness.md#required-behavior).

> **Needs clarification:** whether fairness is required: that one busy account or story can never monopolize Storyteller work or delay control operations such as cancellation. Bounded concurrency is stated; fair admission across accounts and stories is not yet decided or measured.

## Not required

- Autoscaling, or production capacity certification.
- Quantitative objectives for check duration or local resource use of the engineering system ([engineering environment](engineering-environment.md#bounds)).
