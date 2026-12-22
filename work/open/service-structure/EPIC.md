# Service structure | every server-side package can be opened and owned by a person

**State:** In progress
**Selected by:** owner, 2026-12-23

## Outcome

Every server-side package and the Worker's own logic follow the [service structure rule](../../../.agents/rules/service-structure.md): named services with injected dependencies, one kind per file. Behavior, contracts, stored data and guarantees stay as they are. An engineer who opens a package cold can say what it does from its file names and retell an operation from one public method.

The owner is the test of that. Passing checks do not show it.

## Kind of change

Maintenance against the baseline: the requirements of each package stay valid and their specification tests are the judge. Tests move from calling loose functions to calling services; no assertion is lost.

## Issues, in order

| Issue                        | Outcome                                                                                                                                                                                                 | Depends on  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| SERVICES-01                  | Done: the rule is binding and nothing contradicts it                                                                                                                                                    | none        |
| SERVICES-02                  | Done, on `main`: Story Play's start, choose, retry, write and publish are services                                                                                                                      | 01          |
| Owner reads SERVICES-02 cold | Open, on `main`: the shape is accepted, or the rule and the code are corrected before 03                                                                                                                | 02          |
| SERVICES-03                  | A static check refuses a file without a kind, and each kind's plain violations, for converted packages; an unconverted package is listed and the list only shrinks                                      | the reading |
| SERVICES-04                  | The rest of Story Play                                                                                                                                                                                  | 03          |
| SERVICES-05 onward           | One issue per package, largest and most central first: Usage, Document Collections, Storyteller, model execution, Agents, Models, Stories, Admin, Billing, Images, then the smaller ones and the Worker | 04          |

One package is converted at a time where they share files or callers; independent ones may run in parallel. A package lands whole, so no package keeps two structures for long.

## Acceptance

- Each converted package: its unit, integration and affected browser suites pass, its uncovered lines and branches do not grow, and a reader who did not write it can retell its main operations.
- The list of unconverted packages is empty.
- The owner opens packages of their choice and can follow them.
