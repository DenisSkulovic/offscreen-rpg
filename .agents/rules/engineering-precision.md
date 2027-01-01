# Engineering precision | every unit is built from the same drawing

**Owns:** the standard of strictness for everything an agent writes here, the reasons for it, what an agent does when two units differ, and the index of the one format each kind of artifact has. **Does not own:** the formats themselves (the [index](#the-one-format-of-each-artifact) names their owners), the authority of requirements ([requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact)), or how much machinery a solution may have ([the goal](../../AGENTS.md#the-goal)).

**This is a binding decision of the owner.** It applies to every artifact: requirements, code, SQL, tests, documents, configuration and records.

## The microwave

A factory makes microwaves one after another, and nobody can find a difference between two of them. That is not luck, and it is not the talent of whoever stood at the line that day. It comes from the engineering behind the line:

- The specification names every component: what it is for, where it sits, what it connects to, what it must withstand and what it must not do.
- Every specification has the same strict format, so any engineer can read any of them and see at once when something is missing.
- The procedure is followed for every unit. Nobody improves one microwave on the way.
- A unit that heats food but differs from its drawing is a reject. That it works does not matter.
- When a better design is found, the drawing changes first, and then every unit after it.

**Software engineering is no different from designing and mass-producing microwaves.** The principles are the same in every engineering discipline. Here they matter even more: this repository is built by many agents, and none remembers what the last one did, like a line where every worker is new each morning. The written specification is all they share. Where it is vague, each fills the gap in a different way, and the result is many units that work alike and are built differently inside.

Strict formats and strict patterns are what makes this project succeed. A little sloppiness is not a little cost: it is copied, and it grows.

## What follows from it

1. **One kind of artifact, one format.** Its sections, their order, their names and the form of each entry are fixed. You do not choose them, and you do not adapt them to the case at hand.
2. **Two units that answer the same question differently are a defect,** even when both work. Find which answer the rule gives. If the rule gives none, that gap is the defect: raise it, have the answer written down, then make both units follow it. Never add a third way.
3. **The drawing comes before the part.** Nothing is built that its specification does not name, and nothing is built differently and written down later.
4. **"It works" is not acceptance.** An artifact is accepted when it does what is required and is built as specified.
5. **No private improvements.** A better pattern is proposed as a change of the rule. When it is accepted, every unit follows it, not only the one where it was found.
6. **Nothing is left to guess.** When you had to guess, or two agents could read a sentence in two ways, the sentence is wrong. Correct it, or raise it with its owner.
7. **A rule can be checked.** It says what is allowed and what is refused, so that two reviewers reach the same verdict. What a tool can judge, a tool refuses; review keeps the rest.
8. **A defect is corrected twice:** in the unit, and in the rule, template or check that let it through. Otherwise the line produces it again.

**Precision is not volume.** A microwave has no part that serves no purpose, and its drawing has no sentence that decides nothing. Strictness never justifies another layer, another document or another procedure.

## The one format of each artifact

| Artifact                             | Its format                                                                                                                                           | What refuses a departure                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Requirement set of a unit            | [Requirement sets](requirement-sets.md), with its [template](../skills/component-requirements/assets/REQUIREMENTS.md)                                | the [statement check](../project/PROJECT.md#commands), review                  |
| Services and folders of a package    | [Service structure](service-structure.md)                                                                                                            | the statement check, review                                                    |
| Web package, component, hook         | [Stack web](../project/PROJECT.md#what-to-load), [web data](../project/PROJECT.md#what-to-load), [web interface](../project/PROJECT.md#what-to-load) | Lint, the statement check, review                                              |
| Placement of a package or app        | [Architecture boundaries](architecture-boundaries.md)                                                                                                | the [dependency rules](../project/PROJECT.md#commands), review                 |
| TypeScript                           | [TypeScript](../project/PROJECT.md#what-to-load)                                                                                                     | Compiler, lint, Prettier, the [structure gate](../project/PROJECT.md#commands) |
| Tables, queries and migrations       | [Stack data](../project/PROJECT.md#what-to-load)                                                                                                     | Integration tests, `check:history` and `check:schema`, review                  |
| SQL text                             | [SQL](../project/PROJECT.md#what-to-load)                                                                                                            | Review                                                                         |
| HTTP routes                          | [Stack server](../project/PROJECT.md#what-to-load)                                                                                                   | Lint, the unit test of `openapi.json`, review                                  |
| Workflows, activities, other jobs    | [Background work](../project/PROJECT.md#what-to-load)                                                                                                | Replay of recorded histories, review                                           |
| Dashboards, data sources, alerts     | [Grafana content](../project/PROJECT.md#what-to-load)                                                                                                | Tests of the generated files, review                                           |
| Unit test                            | [Testing](testing.md)                                                                                                                                | the statement check, the 500 ms limit, review                                  |
| Integration test                     | [Integration testing](integration-testing.md)                                                                                                        | The time limits, review                                                        |
| End-to-end test                      | [End-to-end testing](end-to-end-testing.md)                                                                                                          | The time limits, review                                                        |
| Product, technical, operations pages | [Documentation](documentation.md), which links the rule of each type                                                                                 | the [document check](../project/PROJECT.md#commands), review                   |
| Decision record                      | [Decision records](decision-records.md)                                                                                                              | the document check, review                                                     |
| Work item                            | [GitHub issues](github-issues.md), with the [template](../../.github/ISSUE_TEMPLATE/work-item.md)                                                    | Review                                                                         |
| Pull request                         | [Pull requests](pull-requests.md), with its [template](../../.github/pull_request_template.md)                                                       | Review                                                                         |
| Commit                               | [Commit messages](git-commits.md)                                                                                                                    | The `commit-msg` hook                                                          |

An artifact that fits no row has no format yet. Raise that before you write one.

## Before you hand off

Put your unit next to another of its kind and read them side by side: the same sections, the same order, the same kinds of file, the same names for the same things, the same shape of statement. Every difference must come from what the unit is for. Correct each one that does not, or, when the other unit is the one that departs, [raise it](service-structure.md#code-that-does-not-comply).

A departure from a format in new or changed work, a new way of doing something that already has one, and a difference seen and not raised are findings of the severity [review policy](review-policy.md#finding-severity-and-blocking) gives them; a departure from the service structure or an architecture law is High.
