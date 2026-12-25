# Repository standard | the server code, SQL, requirements, documentation and unit tests follow one exact format each

**State:** In progress
**Selected by:** owner, 2026-12-25

The owner asked on 2026-12-25 to do for the backend, the apps and everything else what was done for the integration tests, the end-to-end tests and the [frontend](../frontend-standard/EPIC.md): research how the industry does it, make the repository rules stricter, clearer and more conventional, then bring the code to them. Named by the owner: folder and file structure, the choice of boundaries, readable SQL with uppercase keywords and statements broken over lines, documentation, unit tests, and whether the requirement sets follow one pattern and record every aspect they should.

## Outcome

Two units of the same kind differ only in what they are for. Each kind of artifact has one written format, a tool refuses what it can judge, and the [engineering precision rule](../../../.agents/rules/engineering-precision.md) says where each format is.

## Issues

| Issue                                                | Outcome                                                                                   | Depends on   |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------ |
| [RS-01](rs-01-precision-rule/ISSUE.md)               | The owner's standard of precision is a binding rule, with an index of the one format each | none         |
| [RS-02](rs-02-sql/ISSUE.md)                          | Every SQL statement has one layout and one wording, and lint holds it                     | RS-01        |
| [RS-03](rs-03-requirement-format/ISSUE.md)           | Every requirement set has one strict format, and a check refuses departures               | RS-01        |
| [RS-04](rs-04-drain-event-streams/ISSUE.md)          | A release does not cut the live streams of its readers                                    | none         |
| [RS-05](rs-05-typescript-and-structure/ISSUE.md)     | One way to write a server file and one shape for every package                            | RS-01        |
| [RS-06](rs-06-lint/ISSUE.md)                         | Lint holds the new rules                                                                  | RS-02, RS-05 |
| [RS-07](rs-07-oxlint/ISSUE.md)                       | The same lint runs in Oxlint, in seconds                                                  | RS-06        |
| [RS-08](rs-08-fast-checks/ISSUE.md)                  | Unit tests, typecheck and build take seconds                                              | RS-07        |
| [RS-09](rs-09-convert-authn/ISSUE.md)                | Sign-in follows the one format                                                            | RS-08        |
| [RS-10](rs-10-convert-document-collections/ISSUE.md) | Document collections follow the one format                                                | RS-09        |
| [RS-11](rs-11-convert-usage/ISSUE.md)                | Usage follows the one format                                                              | RS-10        |
| [RS-12](rs-12-convert-billing/ISSUE.md)              | Billing follows the one format                                                            | RS-11        |
| [RS-13](rs-13-convert-models/ISSUE.md)               | Models follows the one format                                                             | RS-12        |

The studies of current practice are in `evidence/`. The issues after these convert the units, providers first, each with its requirement set, SQL, tests and code in one issue.
