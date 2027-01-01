# Grafana content | dashboards, links and alerts that answer a question

**Owns:** how dashboards, data sources, the links between them and alert rules are designed, laid out, named, written, checked and removed. **Does not own:** which signals an application sends and what they may contain ([observability package](../../project/PROJECT.md#stacks)), which dashboards this project has ([dashboards of this project](../../project/PROJECT.md#stacks)), how telemetry is designed for a feature ([observability design](../../skills/observability-design-review/SKILL.md)), or when the running system must be consulted ([runtime evidence](../../rules/runtime-evidence.md)).

Every sentence is binding. It adopts [Grafana's dashboard practice](https://grafana.com/docs/grafana/latest/visualizations/dashboards/build-dashboards/best-practices/), whose highest level is dashboards generated from code that nobody edits in the browser, and [Google's monitoring practice](https://sre.google/sre-book/monitoring-distributed-systems/). **A dashboard is not a collection of charts. It is the answer to one question of one reader,** and everything below follows from that.

## The words

| Word        | Means                                                                                        | Used for                                             |
| ----------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Symptom** | What a user or a caller feels: refused, failed, slow, late                                   | The start page, alerts                               |
| **Cause**   | What explains a symptom: a full pool, a slow dependency, a process short of memory           | The cause pages                                      |
| **RED**     | Rate, errors, duration: the three measurements of anything that serves requests or does work | Services, and dependencies as their callers see them |
| **USE**     | Utilization, saturation, errors: the three measurements of anything that can run full        | Pools, queues, memory, the event loop                |

## Principles

1. **Content is code.** Every dashboard, data source, link and alert rule is loaded from files of the repository, and Grafana refuses a change in its interface. An experiment is made in Explore or in a copy that is thrown away; what is worth keeping is written into the source.
2. **Design from the question, never from the signals at hand.** Before a panel is drawn, the requirement set that owns the dashboard states its reader and the question it answers. A requirement names questions, never single panels. Where the question cannot be answered, the missing signal is required of the unit that should send it; a dashboard is never bent around what happens to exist.
3. **Three levels, and links between them.** One start page shows the symptoms of every service on one screen. One page for each service shows its RED by the parts a person can act on, such as routes or queues. Cause pages show what services depend on and the resources they use. A reader goes down by a link that keeps the time range and the variables, and never has to type a query: from the start page to the service, from the service to its cause, from a curve to the traces of that service and time, from a trace to its logs, from a log record to its trace.
4. **Symptoms first.** The start page and every alert show symptoms. A cause is shown where a reader arrives with a symptom in mind. RED is drawn for what serves or works, USE for what can run full; a panel that is neither needs a reason in its description.
5. **One dashboard for one kind of thing.** Environments, services of one kind and instances are values of a variable, never copies of a dashboard. A copy made to change one filter is a finding.
6. **No figure pretends.** No data is drawn as no data, never as zero: in a drawn series no `or vector(0)`, no null shown as zero, no connected gaps. A percentile names what it is a percentile of, a rate what it counts. A figure that stops being reported disappears from the panel and does not keep its last value.
7. **A figure over time comes from a metric, a list of cases from logs.** Counting or averaging log lines in a panel is allowed only for something rare that has no metric yet, and the description says so. Labels that identify one request, one piece of work or one person are never drawn, grouped by or offered as a variable.
8. **Every signal has a home.** Each metric an application may send is drawn in a panel or read by an alert rule. One that is in neither is given its place, or removed from the application, or listed with its reason as kept for Explore; a signal is added together with its place.
9. **Reuse before writing.** For software of others (a database, a broker, an engine, a cluster) take the dashboard of its maintainers, unchanged but for the data source, in a folder of its own, with its origin and version written beside it. Write our own only for what we built, and for a dependency as our programs see it.
10. **An alert has an action and a place to look.** It fires on a symptom, names the dashboard where its cause is sought, and that dashboard has a panel that shows what the alert measures, with its limit where it has one. A rule nobody would act on is deleted.
11. **Small and owned.** Every dashboard belongs to one requirement set. A panel nobody can draw a conclusion from is deleted; so is a dashboard whose question another one answers. A metric that is renamed or removed changes its panels in the same pull request.

## The format of a dashboard

| Part                     | Value                                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                 | `uid` is `<prefix>-<name>`, fixed for good, because links and bookmarks hold it. The title is `<Product> \| <Name>`; the [prefix and the product's name](../../project/PROJECT.md#stacks) are the project's |
| Folders                  | One for our own dashboards, one for those of others                                                                                                                                                         |
| Tags                     | The product, and the level: `start`, `service` or `cause`                                                                                                                                                   |
| Time                     | The last hour, refreshed every 30 seconds, in the browser's time zone. The same on every dashboard                                                                                                          |
| Variables, in this order | The environment where one store holds several, the service where the page serves several, the instance. Every query filters by each variable that its series carry                                          |
| Links                    | At the top: to the start page, and a list of the dashboards of each level from its own down. Each keeps the time range and the variables                                                                    |
| Annotations              | The starts of every process, with its version where the application sends one, on every dashboard                                                                                                           |
| First row                | Without a title: the few figures that answer the dashboard's question, as large numbers with a small curve; on the start page the alerts that fire                                                          |
| Other rows               | One titled row for each part, in the order in which a request or a piece of work passes them. The start page has one row for each service                                                                   |
| Grid                     | 24 columns. A panel is 6, 8, 12 or 24 wide, and all panels of a row have the same height                                                                                                                    |

## The format of a panel

| Part               | Value                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Order in a RED row | Rate, then errors, then duration, from left to right. In a USE row: utilization, saturation, errors                            |
| Title              | What is measured and of what, in a few words, without the unit and without the name of the dashboard                           |
| Description        | Always. What the figure means, what a bad value looks like, and where to look next                                             |
| Unit               | Always set. Durations in seconds, shares in percent from 0 to 100, rates per second                                            |
| Axis               | Rates, counts and durations start at zero. A share has a fixed range                                                           |
| Duration           | The 50th, 95th and 99th percentile in one panel, unless a requirement names another. A mean never stands alone                 |
| Errors             | As a share of the rate where both exist, and drawn in red. No other series is red                                              |
| Threshold          | Only where a requirement names the limit, and then as a line                                                                   |
| Series             | Split by at most one label, and at most ten. Where more values are possible, they are chosen by a variable or shown in a table |
| Legend             | A list for up to three series; otherwise a table with the last and the highest value, sorted                                   |
| Rates              | With `$__rate_interval` in Prometheus and `$__auto` in Loki, never with a fixed window                                         |
| Logs panel         | Newest first, with the fields that identify the case, and a link to its trace                                                  |

## The format of an alert rule

| Part                          | Value                                                                                                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                      | `uid` is `<prefix>-<name>`, fixed for good. The title is the problem as a sentence                                                                                           |
| Annotations                   | `summary` the problem, `since` its beginning, `where` the dashboard and the query to look at. No name of a person, no content, no secret                                     |
| `for`                         | Always set, long enough that a single failure and a fresh start raise nothing                                                                                                |
| `noDataState`, `execErrState` | Always set, each with a comment that says why: whether silence is the problem or the absence of one, and that a store which does not answer neither raises nor ends an alert |
| Limits                        | A number in the query, in the one file of the rules, with the requirement it serves                                                                                          |
| Test                          | An integration test makes the alert fire and end, and shows that a single failure does not raise it                                                                          |

## How it is written

- **In TypeScript, with the [Grafana Foundation SDK](https://github.com/grafana/grafana-foundation-sdk),** pinned to one exact version, in Grafana's current dashboard format: a resource file with its `apiVersion`, as Grafana's own interface writes it. The format before it is deprecated in the SDK. Grafana loads the generated JSON by [file provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/). The generated files are committed, like any generated contract, and never edited by hand.
- **One builder for each kind of panel:** rate, errors, duration, utilization, saturation, a large number, a list of records. A builder sets everything [the format](#the-format-of-a-panel) fixes, so a dashboard's source holds only what is particular to it: titles, descriptions, queries and links. A panel that no builder fits gets a new builder, never options written out in one dashboard.
- **A dashboard's source reads as its rows.** One file for one dashboard, and where that would be too long a folder with one file for each row; metric names are written once and shared with the tests.
- **Data sources have fixed `uid`s,** by which dashboards and alert rules name them, and carry the links between signals: from a metric to its traces (by exemplars where the programs send them, else by a search for the same service and time), from a trace to its logs and metrics, from a log record to its trace.
- **Alert rules are files of Grafana's own alerting,** beside the dashboards, one group for what its alerts are about.

## What refuses a departure

| Check                                   | Refuses                                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unit test                               | A committed file that differs from what its source generates; two dashboards with one `uid`; a panel without a description or a unit; a metric that may be sent and has no home      |
| Integration test, against real backends | A query that returns an error; a series drawn as zero where nothing was measured; a link that leads nowhere; an alert that does not fire, does not end, or fires on a single failure |
| Seen once                               | Before it is handed over, a new or changed dashboard is opened in the running Grafana with real data. The pull request says what was seen, or NOT RUN                                |
| Review                                  | A dashboard without a stated question, a copy, a cause on the start page, a panel nobody can act on                                                                                  |

## After an upgrade of Grafana or the SDK

Generate again and read the diff of the generated files. A diff that changes what a reader sees is handled as a change of that dashboard.
