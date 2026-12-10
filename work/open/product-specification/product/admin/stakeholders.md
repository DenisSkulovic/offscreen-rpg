# Operator stakeholders and context

**Type:** stakeholders and context of use. **Owns:** why the operator product exists, the jobs operators must be able to do, and who does them. **Does not own:** what an operator may do (`authority.md`), the operator surfaces (`accounts-and-spending.md`, `investigation.md`), or the participant product's stakeholders ([stakeholders](../foundations/stakeholders.md)).

## Purpose

The operator product is how the people who run Storyhand understand, support, govern and protect it, and the business behind it, without a shadow database or ad-hoc queries against live data.

## Jobs

| Job                      | An operator must be able to                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Locate a subject         | Find an account, story, operation, case or incident and follow grounded links                                                         |
| Explain an outcome       | Tell apart an account restriction, an exhausted allowance, a delayed operation, a model failure, a rules decision and a display fault |
| Help without corrupting  | See what the participant experiences, investigate, and carry out only a bounded, permitted remedy                                     |
| Operate the live product | See which rules and Storyteller configuration affect which stories, and detect a regression                                           |
| Control spending         | Understand allowances, spending limits and provider cost                                                                              |
| Steward trust            | Keep access to private data bounded, handle reports and privacy requests, and recover from a staff mistake                            |
| Learn                    | Connect arrival, retention, quality, reliability and cost without treating every number as live or causal                             |

## Who does the jobs

- A **persona** is the job a person does on a shift, described by the question they bring:

| Persona              | Everyday question                                                    |
| -------------------- | -------------------------------------------------------------------- |
| Customer support     | What is wrong for this account, and what low-risk remedy is allowed? |
| Customer success     | Where is this relationship stuck, and how does it move?              |
| Engineering          | What did this operation actually do?                                 |
| Story operations     | Which Storyteller and rules behavior is live, and for whom?          |
| Finance              | What is owed, charged and exposed?                                   |
| Product              | How do people arrive and leave?                                      |
| Trust and privacy    | Is this restriction or data request handled fairly?                  |
| Marketing and growth | Who may be offered what?                                             |
| Access governance    | Who can do what, and who did it?                                     |
| Leadership           | Is the service and the business healthy?                             |

- One person may do several jobs. Today the makers do all of them.
- A persona says what the operator product must make possible. It grants nothing (`authority.md`).

## Context of use

- **Where:** a desktop browser, separate from the participant product.
- **Who today:** the makers, operating a development deployment.

## Not required

- Replacing specialized services for payments, email, monitoring or analytics. The operator product integrates them and shows their failed or stale states.
- The fuller back office (grant catalog, action approvals, command center, support cases, live operations, commercial actions, growth analytics): a backlog idea (`work/backlog/operator-back-office/`).
