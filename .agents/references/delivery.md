# Delivery | running a work session and judging it

**Owns:** how a work session of several issues is prepared, kept busy and ended, when an agent asks the owner to plan more work, the measures by which delivery is judged, and how a session is reviewed. **Does not own:** which issues matter and how many may be under way ([GitHub issues](../rules/github-issues.md#a-healthy-mix)), dispatch and integration ([coordination](coordination.md)), models and agent limits ([model policy](../../.claude/MODEL-POLICY.md)), or what quality is ([review policy](../rules/review-policy.md), [verification](../rules/verification.md)).

## What is spent, and for what

A session turns four scarce things into finished, important work:

| Scarce                    | Spent well                                                                         | Wasted                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Elapsed time**          | Independent issues are built side by side; a wait is filled with other chosen work | One issue at a time while others could start; watching a check              |
| **The owner's attention** | Small green pull requests, questions brought together                              | Pull requests that wait in a pile, questions one by one                     |
| **Claude allowance**      | Much value for each percent, and little left over when the week ends               | Left over because no work was chosen; burned on helpers without a real task |
| **The machine**           | One heavy command at a time, always for the issue nearest to its end               | Several at once, or a check run twice                                       |

**Quality is not one of them.** Tests first, the review and green checks are the same in a hurry. When time is short, do fewer issues.

## Before the session

1. Run the [delivery report](../project/PROJECT.md#commands) and read the board.
2. Propose the batch to the owner in one table: each issue, what a person can do afterwards, its [value](../rules/github-issues.md#value) or the one you suggest, what it waits for, and which issues touch the same package. The goal under way comes first, then other P0 and P1 issues that share no mechanism with it. Beside them, offer a small group of older P2 or P3 issues, so that none goes stale: check first that each is still true, and pick those that share no package with the other lines. Order them in two or three [lines of work](#lines-of-work) that do not meet; when the chosen work allows only one, say so, because its pull requests will wait for each other.
3. Say how much of the allowance the session should use: what is left, divided by the hours the owner plans to work until the reset, times the hours of the session. Ask for the hours.
4. Say what is missing: decisions, parts of an epic not agreed, or [too little work](#when-important-work-runs-low).
5. **Wait for the owner's go.** It chooses the listed issues, and the later parts of a listed epic, for the whole session, and it settles the values in the table, which you then enter on the board. No further question is needed between them.
6. **Prepare the first part of each line before the session's time begins:** its worktree, its brief and the requirements read. Otherwise nothing is ready to merge for the first part of the session.

### Lines of work

A line is a row of pull requests that follow each other. Lines meet when they change the same files, and then every merge in one makes work in the other. So before the go, write down for each part, from its issue and its design:

- **The packages it changes.** A package belongs to one line at a time. When a second line needs it, name the part after which it may enter. Two lines may both change an app, but not the same feature in it.
- **What the whole repository shares:** a database migration with its number, `pnpm-lock.yaml`, `openapi.json`, `turbo.json`, a product or system page. Only one open pull request holds each of them.
- **Whether it rewrites the requirements of several packages.** Such a part lands before the lines start, because every line edits the same statements.

A part that cannot be placed waits, or joins the line that it meets. When the plan proves wrong during the session, move the part and say so in the report.

## During the session

- **One developer for each issue, each in its own worktree.** An issue that is one pull request goes to one developer whole. The coordinator reads the result, commits, gets the review and opens the pull request.
- **Start with four developers,** which leaves two of the six places for reviews. Go to more only when the heavy commands do not queue, and to fewer when they do.
- **An empty place is filled only with a chosen issue that is ready.** An unused place costs nothing.
- **A red `main` [stops everything else](../rules/git-lifecycle.md#when-main-is-red).**
- **What you hand over together is [tested together](../rules/git-lifecycle.md#several-open-pull-requests).**
- **Finish before you start:** first a red pull request, a review finding, a finished result to integrate, and only then a new issue.
- **Two issues that touch the same mechanism run one after the other,** in one line of work. A line has [at most three open pull requests, and only its first is kept up to date](../rules/pull-requests.md#order-and-number-waiting). When it is full, its next issue waits, and the free place goes to another line.
- **A blocked issue is put back** with its question. The question goes into the next message to the owner, and another issue starts.
- **Look at the measures about once an hour,** and change something when a line is out of its range. Do not report each look.

## When important work runs low

**An empty list is a warning, not a success.** Only the owner decides what is worth building, and planning takes them time.

- **Tell the owner early:** when fewer P0 and P1 issues can start, or stand behind one that can, than the last session of that length finished. Say it at the start of a session, and again in its report.
- **Plan while others build.** The coordinator prepares the next goal during a session: its parts, their order and the questions only the owner can answer. Two goals that do not touch each other keep everybody busy where one chain of issues cannot.
- **Bring something to decide on:** two or three candidates for the next goal or its parts, each with what a person gains, and the decisions that hold back existing issues.
- **Never go down to P2 or P3 to stay busy.** When P0 and P1 and the older issues that the owner chose [with the plan](#before-the-session) are used up, the session ends.

## The measures

The delivery report for the time of the session prints them, and `--until` ends the period earlier, so a session can be judged long afterwards. Priorities, values, the supply of work and the allowance are always today's, so the session's report records them. The command reads GitHub and changes nothing.

| Measure                                                                       | Tells                                                                                                                                             | Look into it when                                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Agreed issues finished, with `--agreed 462,463`                               | **The result.** Everything else explains it. One closed because it proved unnecessary is settled too                                              | It falls between similar sessions                               |
| Value finished; with `--used 5`, for each percent of the allowance            | **Was it worth it?** The [value](../rules/github-issues.md#value) of the finished epics, and of the finished issues that belong to none           | It falls from week to week                                      |
| Finished issues that are P0 or P1                                             | Direction, for a period without an agreed list                                                                                                    | Under half over a week                                          |
| Pull requests for P0 and P1                                                   | Direction: did the work serve what the owner chose? It counts the issue that a pull request names, so the name must be true                       | Under half over a week                                          |
| Opened to merged, median, and pull requests waiting                           | How long work lies unmerged, the time as a draft included                                                                                         | Over a working day, or six are waiting                          |
| Opened to ready, and ready to merged, medians                                 | Which of the two takes the time: finishing the change, or its wait for the owner                                                                  | Finishing takes much longer than a run of CI, or the wait grows |
| Ready queue empty, for a period of up to a day                                | How long no pull request was ready, not how long the owner waited: fast merges empty it too. Give `--until` as the end of the session, not later. | Never by itself; see opened to ready                            |
| Runs of the code checks for each merged pull request                          | What it costs to keep branches up to date. Only runs within the period count, so a session that ends with open work shows too few                 | Over 2.5                                                        |
| First push green in CI                                                        | Whether work is pushed finished. One replaced by a newer push is not green; a rerun shows only its last result                                    | Under 90%, those replaced left out                              |
| `main` was red                                                                | How long, and how often, a check on `main` stood failed until it passed. A failure run again until green counts from its alarm                    | Any: [an emergency](../rules/git-lifecycle.md#when-main-is-red) |
| P0 and P1 that can start now, behind another issue, and for the owner to plan | How long the work lasts                                                                                                                           | [Important work runs low](#when-important-work-runs-low)        |
| Weekly allowance used                                                         | Pace, and what would be left over at the reset if the week went on as it began                                                                    | More than 10% would be left over, or it would not last          |

- **They are signals, not goals.** DORA names [setting metrics as a goal](https://dora.dev/guides/dora-metrics/) as the first pitfall: a counted number gets fed. So the number of pull requests, lines, agents and tokens is no measure here, and nobody splits an issue or picks an easy one to raise a figure.
- **Read speed and quality together.** More issues finished with more repairs or a red `main` is not better. DORA's five metrics are paired in the same way.
- **Compare only with our own earlier periods,** of similar work. An issue is not a unit of size.
- **The week judges value, not the session.** An epic counts when it is finished, so a session spent on a large one looks poor until its end. Several small issues add up to as much as a large one, so the command shows of which values the sum is made: many ones and no three is a poor week.
- **The percent is that of the whole account,** other work with Claude included. Say so when there was any.
- **Behind the pace of the allowance:** first more chosen work; when it is missing, planning with the owner; then, with the owner's yes, a stronger model for a hard design or a risky review. Never more agents without a task. **Ahead of it:** fewer issues side by side, not lighter checks.
- **A percent does not always buy the same.** When the plan or its limits change, say so, and convert before you compare.

## The review of a session

A session that nobody judges teaches nothing. It is judged after the owner has merged what waits, with `--until` set after the last merge: work counts when it is on `main`. The review takes about half an hour of the owner's time and has four steps:

1. **The coordinator reports,** as below. It judges its own work, so it checks each figure against the records first and says plainly what went wrong.
2. **Somebody else judges,** when the owner wants it: another model or a fresh agent. It has seen nothing, so it gets the report with the facts apart from the opinions, what is not proven, where the coordinator is unsure, and links to check it. Its claims are checked like any other.
3. **Both questions about the allowance are answered:**

   |                  | Little left over                                         | Much left over                               |
   | ---------------- | -------------------------------------------------------- | -------------------------------------------- |
   | **Much value**   | As it should be                                          | Choose more work: the owner's planning lacks |
   | **Little value** | Wrong work, or too much rework: find out which, and stop | Both: talk about the goals first             |

4. **One change is chosen for the next session,** and that session's review says whether it helped. A rule changes only when the same thing happened twice, or when `main` broke.

The report and the chosen change become a comment on [the issue that holds them all](../project/PROJECT.md#tracker), so that sessions can be compared.

### The report

End with the [checkpoint report](checkpoint-report.md), and before it at most ten lines:

1. What a person can do now that they could not before.
2. Issues finished, of those agreed; what was not finished, and why.
3. The value finished, for each percent used, beside the earlier sessions.
4. The other measures, and the one that was out of range, with its cause.
5. Elapsed time, the allowance before and after, the agents started by model, and the rework: which first pushes failed and why, what the reviews found, and which pull requests repaired work of the same session. No title tells that, so name them.
6. What held the session back most, and the change you propose.
7. What nobody has tried yet: the new things that no person has used, and those that never ran for real.
8. What waits for the owner: pull requests in the order to merge, decisions, and work to plan.
