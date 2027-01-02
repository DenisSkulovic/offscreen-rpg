# Capacity

**Type:** capacity view. **Concern:** how much does each part carry, how does it grow, and is that enough for the design load?

**Requirements it satisfies:** the [design load](../system/performance-and-capacity.md#design-load) and [growing with the load](../system/performance-and-capacity.md#growing-with-the-load).

Every part that limits how much the system carries stands here once. A part with a limit is not a fault: a bridge has a weight it is built for, and so has each part below. The view puts three numbers side by side: what one unit carries, how many units run, and what the design load asks.

## How to read it

- **What the system carries is one unit's number times the units that run.** Where a part cannot be multiplied, the part's own ceiling is the system's.
- **Where a number comes from** is said with it. _Measured_ names the run. _Set_ is a limit that the source enforces and that nobody has tried at that load. _Estimate_ is reckoned from other numbers. _Not measured_ means nobody knows.
- **A carried load needs a proof.** [What proves each number](#what-proves-each-number) names the run that anybody can repeat. A number without one is a setting or an estimate, and no verdict better than "not measured" rests on it alone, unless the setting itself is below what is asked.
- **The verdict** compares what runs in a release today with the [row of the design load](../system/performance-and-capacity.md#design-load).

| Verdict | Means |
| --- | --- |
| More than enough | At least three times what is asked |
| Enough | Above what is asked, with room for the loss of one unit |
| Just enough | What is asked, without room |
| Not enough | Below what is asked; more units or a larger part reach it |
| Critically not enough | Far below, or no way to reach it exists yet |
| Not measured | No number to compare |

## Units that are added

Each is a process that holds nothing another process needs, so a second one can run beside it. All counts are values of the [release defaults](../../infra/kubernetes/environments/defaults.yaml) ([WL-1](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#workloads-and-rollout)): nothing changes them while the system runs.

| Unit | What fills it | One unit carries | Run today | When one is removed |
| --- | --- | --- | --- | --- |
| API | Open story pages | 500, _set_ ([SP-198](../../packages/domain/story-play/REQUIREMENTS.md#bounds), [API-141](../../apps/api/REQUIREMENTS.md#settings)). _Measured_ with 2 ms added to each database round trip: 500 pages without a failed read at 479 MB, 1,000 pages with 463 failed reads; what gives way is the pool, not memory ([issue 306](https://github.com/DenisSkulovic/offscreen-rpg/issues/306)) | 1 | Its pages are ended when the stop begins, and each browser comes back after 1 to 10 seconds of its own ([API-144](../../apps/api/REQUIREMENTS.md#event-streams)); the rest drains within 20 seconds ([API-65](../../apps/api/REQUIREMENTS.md#bounds)) |
| API | Requests | _Not measured_. Each signed-in request reads the session in the database ([AN-21](../../packages/platform/authn/REQUIREMENTS.md#reading-the-session)) | 1 | As above |
| API | Database connections | 5 in its pool, _set_; a caller waits 2 seconds and is then refused ([DB-39](../../packages/foundation/db/REQUIREMENTS.md#bounds)) | 1 | – |
| Web | Pages rendered | _Not measured_ | 1 | Drains within 20 seconds |
| Worker, story work | Steps at the same time: model calls, tool calls and picture steps | 20, _set_ ([WRK-57](../../apps/worker/REQUIREMENTS.md#bounds)). A model call keeps its place for as long as the answer streams. Memory with all 20 in use is _not measured_ | 1 in the local cluster, none by default | It finishes what it holds for up to 360 seconds ([WRK-58](../../apps/worker/REQUIREMENTS.md#bounds)); what is left is begun again by another |
| Worker, payment events | Events in hand | 5, _set_ ([WRK-57](../../apps/worker/REQUIREMENTS.md#bounds)) | With the story work | Unfinished events go back to the queue |
| Gateway | Connections | _Not measured_; it sets no limit of its own | 1 | – |

The scheduled jobs are units of another kind: each runs alone, so its ceiling is what one run takes.

| Job | One run carries | Every |
| --- | --- | --- |
| Recovery of story work | 100 attempts and 100 picture jobs ([SP-199](../../packages/domain/story-play/REQUIREMENTS.md#bounds)) | Minute |
| Costs still to be corrected | 100 at a time, until none is due or 3 minutes have passed | 5 minutes |
| Payment events that were missed | 10,000 events and 1,000 orders ([BIL-167](../../packages/commerce/billing/REQUIREMENTS.md#bounds)) | 5 minutes |
| Accounts to erase | 20 ([AE-9](../../packages/domain/account-erasure/REQUIREMENTS.md#bounds)) | Hour |

## Parts that all units share

These are not multiplied by adding a process. Each has one ceiling, and every unit takes from it.

| Part | Ceiling | Who takes from it | How it grows |
| --- | --- | --- | --- |
| PostgreSQL, connections | 100, one instance, _set_ in the release defaults. Nothing stands between the processes and the database | Each API 5. Each Worker 5 for each role it runs. Temporal 24, and 48 while it is replaced. Each job its own. A new process beside the old one during a rollout counts twice. Nothing adds these up ([KUB-30](../../infra/kubernetes/REQUIREMENTS.md#what-every-workload-meets) is not built) | A larger instance, a higher limit, or a pooler between |
| PostgreSQL, session reads | About 9,000 a second, _measured_ roughly and alone: two cores, nothing else running, not through the API ([issue 629](https://github.com/DenisSkulovic/offscreen-rpg/issues/629)) | Three statements for each signed-in request; one statement every four seconds for each open page | A larger instance |
| Usage's one lock | 236 changes of money a second, _measured_ with 24 accounts ([issue 630](https://github.com/DenisSkulovic/offscreen-rpg/issues/630)). Every change in the system waits for it ([USG-44](../../packages/commerce/usage/REQUIREMENTS.md#invariants)) | Up to four changes for each model call | By design only: a lock for each payer, 1,250 a second ([USG-316](../../packages/commerce/usage/REQUIREMENTS.md#bounds), not built) |
| Redis | 64 MB, one instance; when full, the keys unused for longest go ([RDS-4](../../infra/kubernetes/platform/redis/REQUIREMENTS.md#the-server)). Messages a second _not measured_ | Rate counts and the notices of changed stories: every API receives the notices of every story | More memory; a second instance is not designed |
| Temporal | One of each of its four services at 384 MiB, 512 parts for histories that never change after the install ([TMP-7](../../infra/kubernetes/platform/temporal/REQUIREMENTS.md#invariants)), one partition for the queue ([TMP-9](../../infra/kubernetes/platform/temporal/REQUIREMENTS.md#keeping-its-state)). Steps a second _not measured_ | Every step of every attempt and picture | More of each service; more partitions |
| RabbitMQ | 10,000 waiting payment events, then new ones are refused and the five-minute job finds them ([MQ-6](../../infra/kubernetes/platform/rabbitmq/REQUIREMENTS.md#the-queues-of-payment-events)) | Payment events only | More Workers for payment events |
| Model and picture providers | Unknown to the system. No limit of a provider is recorded, and a refusal for load is not waited out | Every model call | An agreement with the provider |
| The cluster | One node on a workstation, shared with development: 12 cores and 13.6 GiB. No hosted environment exists ([deployment](deployment.md)) | Everything | More nodes, in an environment that has them |

## What one person may ask for

These keep one person from filling a part alone, and give the rows of the design load their upper edge.

| Limit | Value | Counted |
| --- | --- | --- |
| Story work that one account has open | 3 of each purpose ([USG-287](../../packages/commerce/usage/REQUIREMENTS.md#spending-goes-on-until-a-limit-is-used-up)) | In the database, for the whole system |
| Commands that start story work | 20 a minute for an account, 60 for an address ([API-27](../../apps/api/REQUIREMENTS.md#how-often)) | In Redis for the whole system; in each process alone while Redis is away |
| Every other route | 300 a minute ([API-28](../../apps/api/REQUIREMENTS.md#how-often)) | As above |
| Open pages of one account | 4, and 2 for one story ([SP-198](../../packages/domain/story-play/REQUIREMENTS.md#bounds)) | Within one process, so more with each API that runs |
| Work of one attempt | 40 model calls, 80 tool calls, 5 minutes ([SP-197](../../packages/domain/story-play/REQUIREMENTS.md#bounds)) | For each attempt |

## The design load against what runs

Each row takes one line of the [design load](../system/performance-and-capacity.md#design-load) and follows it to the part that gives way first. Units needed are _estimates_ from the numbers above.

| The design load asks | First limit | Runs today | Needed | Verdict |
| --- | --- | --- | --- | --- |
| 7,500 open story pages | 500 for each API | 500 | 15 APIs, and so 75 database connections | Not enough |
| 350 pages opened a second | Session reads and the API's pool | One API with 5 connections | Not measured | Not measured |
| 500 stories written at the same moment | 20 steps for each Worker | 20 | 25 Workers, and so 125 database connections, or more steps in one Worker | Critically not enough |
| 650 changes of money a second | Usage's one lock, 236 a second | 236 | The lock for each payer | Not enough, until [issue 630](https://github.com/DenisSkulovic/offscreen-rpg/issues/630) is built |
| 100 pictures made at the same moment | A release has no picture generator | None | The generator, then places among the Worker's steps | Critically not enough |
| 10 payments a second for a minute | 5 events in hand, 10,000 waiting | 1 Worker | One Worker, _estimate_: 600 events wait at most | Enough |
| 50 sign-ins a second for a minute | The identity provider, and the API's pool | One API | Not measured | Not measured |
| All open pages come back within 10 seconds | 750 pages a second, each with four statements, against the API's pools | One API | Not measured | Not measured |
| The database connections of all of the above | 100 | 34 at most | About 250 at 15 APIs and 25 Workers with Temporal | Critically not enough |
| The memory of all of the above | 13.6 GiB on one shared node | 8.6 GiB of limits | About 45 GiB of limits | Critically not enough |
| The loss of one unit is no outage | Two of each kind that answers people | One of each | Two | Not enough |

## What proves each number

A test of a limit shows that the limit holds: page 501 is refused. Only a run under load shows that the 500 before it are carried. Both are named here, and the [requirements of the runs](../../infra/development/REQUIREMENTS.md#measuring-at-the-design-load) say what each refuses to touch.

| Number | Run that repeats it | What the run does not cover |
| --- | --- | --- |
| One API keeps 500 story pages up to date | `pnpm dev:load:pages 500`, and with `failures` the loss of Redis, the database and the process (DEV-95 to DEV-99) | Several APIs at once, a real network, stories with passages, several tabs of one account |
| A process refuses the page after its last | The specification tests of [SP-198](../../packages/domain/story-play/REQUIREMENTS.md#bounds) | That the pages before it are carried |
| 236 changes of money a second | `pnpm dev:load:money` (DEV-75 to DEV-79) | More than 24 accounts, a database on another machine |
| Statements stay fast with 50,000 accounts | `pnpm dev:load` (DEV-71, DEV-72) | Many connections at once; statements that no test sends |
| A Worker takes no more than its 20 steps | The specification tests of [WRK-47](../../apps/worker/REQUIREMENTS.md#required-behavior): the cap is handed to Temporal's own limit | That 20 steps fit its memory and its connections |
| About 9,000 session reads a second | None that can be repeated: a trial by hand, recorded on [issue 629](https://github.com/DenisSkulovic/offscreen-rpg/issues/629) | Everything but the one statement |
| Every other number of this view | None | – |

No run puts the whole design load on the system, and none runs several processes of one kind. Until one does, the design load is not met ([issue 629](https://github.com/DenisSkulovic/offscreen-rpg/issues/629)).

## How fast a unit is added

Today nobody and nothing adds one: a count is changed in the values and rolled out by a person. A burst is therefore carried only by what runs.

_Target_, by [growing with the load](../system/performance-and-capacity.md#growing-with-the-load) and the [epic on growing with the load](https://github.com/DenisSkulovic/offscreen-rpg/issues/891): units are added and removed without a person. What is known about the time this takes, from the platform's own documentation:

- The platform looks at the load every 15 seconds and by default at most doubles a kind of unit in a minute. It waits five minutes before it removes one, so a short dip does not take units away.
- A new process has to start and be found ready before it takes load. For the API that is up to two minutes by its own probes.
- Together this is one to three minutes. A burst that is shorter than that meets only the units that were already there, which is why the floor and the spare room are part of the design and the largest number of units is not the whole answer.
- The largest number of units is decided by the shared parts above, first of all by the database connections.

## What is known to be missing

Each gap is a `Defect:` entry in the requirement set of its unit, or a requirement marked as not built; the [epic on growing with the load](https://github.com/DenisSkulovic/offscreen-rpg/issues/891) repairs them.

| Gap | Recorded in |
| --- | --- |
| Every process runs once, and nothing adds or removes one | [Chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#defects-to-fix) |
| The chart sets neither the pool nor the number of open pages, and gives the API less memory than 500 pages took | [Chart](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#defects-to-fix) |
| Nothing adds up the database connections of a rollout | [Kubernetes](../../infra/kubernetes/REQUIREMENTS.md#defects-to-fix) |
| A Worker's 20 steps share 5 connections, and nothing relates the two | [Worker](../../apps/worker/REQUIREMENTS.md#defects-to-fix) |
| The Worker's memory under full load is unknown | [Worker](../../apps/worker/REQUIREMENTS.md#defects-to-fix) |
| The limits of the model and picture providers are unknown to the system | [Model Execution](../../packages/ai/model-execution/REQUIREMENTS.md#defects-to-fix) |
| The Gateway runs once and was never tried with thousands of open pages | [Gateway](../../infra/kubernetes/platform/gateway/REQUIREMENTS.md#defects-to-fix) |
| Temporal was never tried at the load of 500 stories | [Temporal](../../infra/kubernetes/platform/temporal/REQUIREMENTS.md#defects-to-fix) |
| All money changes wait for one lock | [Usage](../../packages/commerce/usage/REQUIREMENTS.md#bounds), [issue 630](https://github.com/DenisSkulovic/offscreen-rpg/issues/630) |
| No run has put the whole design load on the system | [Issue 629](https://github.com/DenisSkulovic/offscreen-rpg/issues/629) |
