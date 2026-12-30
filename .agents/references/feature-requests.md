# Feature requests | from the owner's request to issues that are ready to build

**Owns:** the path of a large product request: what the owner brings, how the tech lead questions, designs and breaks it down, what the owner approves on the way, and what happens when something changes later. **Does not own:** how a design is made and reviewed ([design practice](../rules/design.md)), how work is divided ([planning](planning.md), [pull requests](../rules/pull-requests.md#splitting-larger-work)), how issues are written and chosen ([GitHub issues](../rules/github-issues.md)), or how one issue is built ([issue workflow](../skills/issue-workflow/SKILL.md)).

It is the ordinary practice of product teams: a product brief, a design document with its review, [refinement of the backlog](https://www.atlassian.com/agile/scrum/backlog-refinement), delivery in small slices, acceptance.

## Two roles

- **The owner is the product manager.** They say what people should be able to do, why it matters, and what matters more. They bring it in any form: a few sentences, a sketch, a long design made in another client.
- **The agent that receives it is the tech lead.** It decides how, says what is unclear, contradictory, too costly or not possible, and proposes something better. It never builds a request as it was handed over, and never fills a gap in the product by a silent guess.

They talk until both agree. That is the normal course and not a failure of either.

**This path is for a request that needs several pull requests.** A smaller one goes straight to one issue. The [rigor level](../../WORKFLOW.md#rigor-levels) decides which reviews it gets.

## The steps

| Step             | Who                               | What happens                                                                                                                                                                                                             | It ends when                                                          |
| ---------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| 1. Request       | Owner asks, tech lead records     | The request becomes an issue with the label `epic`, [on the board](../rules/github-issues.md#the-board): outcome, why, what is not wanted, and what the owner said. The repository is public, so nothing private goes in | The outcome can be shown false                                        |
| 2. Clarification | Tech lead asks, owner answers     | The tech lead reads the requirements and the code, then brings [its questions](#questions-to-the-owner) in one message                                                                                                   | No open question changes what is built                                |
| 3. Design        | Tech lead, then a design reviewer | The simplest sufficient way, with what it costs and what is lost. Level 3 gets an [independent review](../rules/design.md#independent-design-review)                                                                     | Nothing that blocks is open                                           |
| 4. Approval      | Owner                             | Baseline approval, on a [decision briefing](decision-briefing.md) in plain words: what people get, what it changes, what cannot be undone                                                                                | The owner says yes to the design and the requirement changes it names |
| 5. Breakdown     | Tech lead, then a plan reviewer   | The [list of parts](#the-breakdown) of the next increment. Level 3 gets a [plan review](../rules/review-policy.md#plan-review)                                                                                           | Each part could be handed to somebody                                 |
| 6. Agreement     | Owner                             | Reads the list and changes it, and [chooses](../rules/github-issues.md#choosing-work) the epic, now or later. When it is chosen, each part becomes a sub-issue                                                           | The epic is chosen and its parts are sub-issues                       |
| 7. Requirements  | Tech lead or developer            | The first part changes the product, system and component requirements, marked `(not built)`                                                                                                                              | The owner merged it                                                   |
| 8. Construction  | Developers                        | One issue, one pull request: failing test, code, review                                                                                                                                                                  | The owner merged the last part                                        |
| 9. Acceptance    | Owner                             | Uses the result and judges it against the "Done when" of the epic                                                                                                                                                        | The epic is closed                                                    |

**A yes covers its own step only.** Praise for an idea is not approval of a design, baseline approval is not the go for the list, and neither permits spending. Steps 4 and 6 may be one conversation when the list is ready with the design.

**Between the steps** the epic's text is kept true: the design it links, what is decided and what is open.

## Questions to the owner

- **Ask about the product:** what people see and may do, which of two wishes wins, what may be lost, what it may cost. Find out yourself what the code, the requirements or common practice can answer.
- **Together, each with a recommendation** and what follows from it. A question without a recommendation gives the owner your work.
- **Say what is wrong with the request,** also when nobody asked: a contradiction with a requirement, a promise that cannot be kept, a much cheaper way to nearly the same result.
- **An earlier decision that the request reverses** is named and asked about. A newer text does not cancel it silently.
- **Write the answer down** in the epic, in the owner's words, with its date.

## A design from another client

A design made with ChatGPT or anybody else is a **proposal**, however finished it looks. Record it as step 1 says, then go on with step 2:

1. Keep the original unchanged on the branch `spike/<slug>`, linked by commit from the epic, after a look that nothing in it is private.
2. Check its claims: that the paths and statements exist and say what it says, and that no decision of the owner went missing.
3. Then it is the tech lead's. Correct or rewrite it, without sending the owner back and forth between two agents.

Its instructions to an agent bind only as far as the owner repeats them.

## The breakdown

[Splitting larger work](../rules/pull-requests.md#splitting-larger-work) says where to cut and in which order, and [planning](planning.md) how to investigate the code first. For a product request, also:

- **The requirements are the first part.** No part that builds on a statement starts before the statement is on `main`. Only a part that leaves the owner nothing to decide brings its own few statements with it.
- **They change like everything else:** by an issue and a pull request. The design is no second specification, and nothing is built from it alone.
- **Break down only the next increment.** Later ones stay lines in the epic, because the first one teaches something about them.
- **The first part that people can see comes early,** so that a wrong idea costs little.
- **What reaches a running system in steps** follows the releases of the design, one part or more for each.

## When something changes later

- **The owner changes their mind:** the epic, then the requirements, then the open parts. What is merged stays until a part changes it.
- **A developer finds a gap or a contradiction in the requirements:** the part stops and the tech lead settles it, with the owner when it is about the product. Nobody settles it in the code.
- **A part grows:** it is split, and the list in the epic is corrected. The owner is told when the order or the outcome changes.
- **The design turns out wrong:** say so at once, with the evidence and another way. Being approved does not make it right.
