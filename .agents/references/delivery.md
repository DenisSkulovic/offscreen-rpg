# Delivery | running a work session and judging it

**Owns:** how a work session of several issues is prepared, kept busy and ended, when an agent asks the owner to plan more work, and the measures by which delivery is judged. **Does not own:** which issues matter and how many may be under way ([GitHub issues](../rules/github-issues.md#a-healthy-mix)), dispatch and integration ([coordination](coordination.md)), models and agent limits ([model policy](../../.claude/MODEL-POLICY.md)), or what quality is ([review policy](../rules/review-policy.md), [verification](../rules/verification.md)).

## What is spent, and for what

A session turns four scarce things into finished, important work:

| Scarce                    | Spent well                                                                         | Wasted                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Elapsed time**          | Independent issues are built side by side; a wait is filled with other chosen work | One issue at a time while others could start; watching a check              |
| **The owner's attention** | Small green pull requests, questions brought together                              | Pull requests that wait in a pile, questions one by one                     |
| **Claude allowance**      | Used up by the end of each week, on P0 and P1                                      | Left over although P1 work was ready; burned on helpers without a real task |
| **The machine**           | One heavy command at a time, always for the issue nearest to its end               | Several at once, or a check run twice                                       |

**Quality is not one of them.** Tests first, the review and green checks are the same in a hurry. When time is short, do fewer issues.

## Before the session

1. Run `pnpm repo:delivery` and read the board.
2. Propose the batch to the owner in one table: each issue, what a person can do afterwards, what it waits for, and which issues touch the same package. The goal under way comes first, then other P0 and P1 issues that share no mechanism with it.
3. Say what is missing: decisions, parts of an epic not agreed, or [too little work](#when-important-work-runs-low).
4. **Wait for the owner's go.** It chooses the listed issues, and the later parts of a listed epic, for the whole session. No further question is needed between them.

## During the session

- **One developer for each issue, each in its own worktree.** An issue that is one pull request goes to one developer whole. The coordinator reads the result, commits, gets the review and opens the pull request.
- **Start with four developers,** which leaves two of the six places for reviews. Go to more only when the heavy commands do not queue, and to fewer when they do.
- **An empty place is filled only with a chosen issue that is ready.** An unused place costs nothing.
- **A red `main` [stops everything else](../rules/git-lifecycle.md#when-main-is-red).**
- **What you hand over together is [tested together](../rules/git-lifecycle.md#several-open-pull-requests).**
- **Finish before you start:** first a red pull request, a review finding, a finished result to integrate, and only then a new issue.
- **Two issues that touch the same mechanism run one after the other.**
- **A blocked issue is put back** with its question. The question goes into the next message to the owner, and another issue starts.
- **Look at the measures about once an hour,** and change something when a line is out of its range. Do not report each look.

## When important work runs low

**An empty list is a warning, not a success.** Only the owner decides what is worth building, and planning takes them time.

- **Tell the owner early:** when fewer than six P0 and P1 issues can start, or fewer than twelve can start or stand behind another. Say it at the start of a session, and again in its report.
- **Bring something to decide on:** two or three candidates for the next goal or its parts, each with what a person gains, and the decisions that hold back existing issues.
- **Never go down to P2 or P3 to stay busy.** When P0 and P1 are used up, the session ends.

## The measures

`pnpm repo:delivery --since 5h` prints them, and `--until` ends the period earlier, so a session can be judged long afterwards. Priorities, the supply of work and the allowance are always today's, so the session's report records them. The command reads GitHub and changes nothing.

| Measure                                                                       | Tells                                                                                                                          | Look into it when                                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Agreed issues finished, with `--agreed 462,463`                               | **The result.** Everything else explains it. One closed because it proved unnecessary is settled too                           | It falls between similar sessions                               |
| Finished issues that are P0 or P1                                             | Direction, for a period without an agreed list                                                                                 | Under half over a week                                          |
| Pull requests for P0 and P1                                                   | Direction: did the work serve what the owner chose? It counts the issue that a pull request names, so the name must be true    | Under half over a week                                          |
| Opened to merged, median, and pull requests waiting                           | How long work lies unmerged, the time as a draft included                                                                      | Over a working day, or six are waiting                          |
| First push green in CI                                                        | Whether work is pushed finished. One replaced by a newer push is not green; a rerun shows only its last result                 | Under 90%, those replaced left out                              |
| `main` was red                                                                | How long, and how often, a check on `main` stood failed until it passed. A failure run again until green counts from its alarm | Any: [an emergency](../rules/git-lifecycle.md#when-main-is-red) |
| P0 and P1 that can start now, behind another issue, and for the owner to plan | How long the work lasts                                                                                                        | [Important work runs low](#when-important-work-runs-low)        |
| Weekly allowance used                                                         | Pace: compare it with the share of the week that has passed                                                                    | More than ten points apart                                      |

- **They are signals, not goals.** DORA names [setting metrics as a goal](https://dora.dev/guides/dora-metrics/) as the first pitfall: a counted number gets fed. So the number of pull requests, lines, agents and tokens is no measure here, and nobody splits an issue or picks an easy one to raise a figure.
- **Read speed and quality together.** More issues finished with more repairs or a red `main` is not better. DORA's five metrics are paired in the same way.
- **Compare only with our own earlier periods,** of similar work. An issue is not a unit of size.
- **Behind the pace of the allowance:** start more chosen work, or tell the owner that it is missing. **Ahead of it:** fewer issues side by side, not lighter checks.

## The session's report

End with the [checkpoint report](checkpoint-report.md), and before it at most ten lines:

1. What a person can do now that they could not before.
2. Issues finished, of those agreed; what was not finished, and why.
3. The measures, and the one that was out of range, with its cause.
4. Elapsed time, the allowance before and after, the agents started by model, and the rework: which first pushes failed and why, what the reviews found, and which pull requests repaired work of the same session. No title tells that, so name them.
5. What held the session back most, and one change for the next session. A rule changes only when the same thing happened twice.
6. What nobody has tried yet: the new things that no person has used, and those that never ran for real.
7. What waits for the owner: pull requests in the order to merge, decisions, and work to plan.
