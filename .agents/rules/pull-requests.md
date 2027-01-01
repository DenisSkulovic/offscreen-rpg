# Pull requests | one change a person can follow

**Owns:** what one pull request to `main` holds: its kind, its size, how larger work is split and ordered, how many wait at once, its description and how a review comment is answered. **Does not own:** branches, opening, merging and what follows ([Git lifecycle](git-lifecycle.md#pull-request-to-main)), commit messages ([commit policy](git-commits.md)), what the independent review checks ([review policy](review-policy.md)), or how code is written so that a diff can be read ([code quality](code-quality.md#the-scroll-test)).

It adopts [Google's guidance on small changes](https://google.github.io/eng-practices/review/developer/small-cls.html), with limits set for one owner who reviews the work of many agents.

## Who reads it

The owner reads every pull request before merging it, and reads it by scrolling: which areas changed, which kinds of files, in what way. A line is read closely only when something looks unusual. The independent review, where the [rigor level](../../WORKFLOW.md#rigor-levels) asks for one, reads the mechanism in depth before that; it does not replace the owner's understanding.

So a pull request is finished when the owner can say, after one pass, what changed, where, why, and what could go wrong. Agents write faster than a person can read, so the owner's attention is the limit, and the author does the work of making it easy.

## One pull request, one change

**(B) A pull request is one issue: one outcome, stated in one sentence without "and also".** It is complete: everything its kind needs (for a behavior its requirements, tests, code and documentation) is in it, with every check green. Merged alone, with nothing after it, it leaves `main` working.

**(B) It is of one kind.** The kind tells the owner how to read it:

| Kind         | Holds                                                                                                        | The owner looks for                                |
| ------------ | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Behavior     | What the system or a tool does differently, with its requirement and tests                                   | Is this what I want, and is it in the right place? |
| Refactoring  | The same behavior in a better shape; no specification test changes its meaning                               | Is it simpler, and is it only that?                |
| Mechanical   | One repeated edit: a move, a rename, formatting, a generated update                                          | Is it the same edit everywhere?                    |
| Data         | A migration of stored data, with only the code that must ship with it                                        | Can data be lost, and can it be undone?            |
| Dependencies | Version changes and the edits they force                                                                     | Why now, and what breaks?                          |
| Documents    | Requirements, designs, rules and records, with at most the checks that guard them and expected-failure tests | Do I agree with the words?                         |

A refactoring that prepares a behavior goes first, as its own issue and pull request; that includes the [reshaping](service-structure.md#code-that-does-not-comply) of an operation the behavior is about to change, unless the move is small. A small cleanup inside the lines the change touches anyway stays with it. A defect found on the way is not fixed here, unless the change cannot work without it; [where it goes](github-issues.md#what-gets-an-issue) depends on its weight.

## Size

**The size is what the [size report](../project/PROJECT.md#commands) prints:** the lines added in the rows for code and config and docs, and the files in every row but generated. Removed lines do not count: they are quick to read.

|                            | Aim for   | Not without the owner's agreement |
| -------------------------- | --------- | --------------------------------- |
| Lines added, without tests | up to 400 | above 1000                        |
| Files, with tests          | up to 20  | above 50                          |

- **Between the two,** the description says in one sentence why it was not split.
- **Above the second,** the owner agrees before the work is built, not when it is finished. When a change grows past it unexpectedly, stop and split it.
- **A mechanical pull request may exceed both** when one sentence describes every edit in it. That sentence, and the command that made the edits when there is one, stand first in its description. An edit that does not fit the sentence does not belong in it.
- **Tests are not counted in lines but are still read.** When they are more than about three times the code, say why.

**Too small is also a defect.** Every pull request costs the owner a look and a merge. Fixes of one kind in one area that wait together go together, under one sentence that covers them all. One that only offers what the next one uses is a part of that one. A very small one stands alone when it is urgent, when it is risky, or when it belongs to nothing else. A corrected link never gets its own pull request: it goes with the work it belongs to.

## Splitting larger work

**Plan the sequence before building,** never by cutting up a finished branch. Work that needs several pull requests is an epic, and its plan lists each one as an issue: its sentence, its kind, its expected size and what it needs first. The owner reads that list before the first one is built, so that every pull request arrives as an expected step.

Cut where the result still makes sense alone:

1. **Requirements first,** when the owner has something to decide: the statements land marked `(not built)`, each with its expected-failure test (`it.todo` or `it.fails`).
2. **Preparation:** refactorings and moves that make room for the change.
3. **Thin slices of behavior,** each one useful or at least testable from its entry to its data. Prefer a slice through all layers to one layer at a time. Where one unit provides something and others use it, the provider and its first real use are one pull request; the provider goes first alone only when both together would be over the [size](#size) to aim for.
4. **Exposure:** the route, screen or schedule that makes it reachable. Until then the unfinished capability cannot be reached by anyone.
5. **Removal.** What a pull request replaces goes in that same pull request. Where old and new must [exist together](code-quality.md#replacing-and-retiring-code-before-production) for a while, the plan names the later one that removes the old.

A conversion of many units to one pattern lands the first unit alone, so that the owner judges the pattern once. Each later unit is its own pull request, and says that it follows the first.

Never split a transaction, a security boundary or a migration from the code that makes it safe, never put the tests of a changed behavior in another pull request than its code (the expected-failure tests of a requirements-first step excepted), and never split by file count alone. Existing tests that are only rewritten, with the code unchanged, are a refactoring of their own: they land before the change they protect.

## Order and number waiting

- **At most six wait for the owner at once.** Others stay drafts or are not started. Work on what is waiting before you open more: finished work that nobody has read is not progress.
- **Independent ones** start from `main` and can be merged in any order.
- **One that needs an unmerged one** waits for it. When waiting would stop the work, it branches from that branch, is opened as a draft with that branch as its base, and names it in the description. Its diff then shows only its own change, and GitHub points it to `main` when the first is merged. No chain is longer than three.
- **Only the first of a chain is kept up to date and green.** The ones behind it stay drafts and are left as they are when something lands, even when GitHub shows a conflict: no merge of `origin/main`, no further CI run. When the one before it has landed, it is the first: merge `origin/main` into it once, push, and mark it ready when CI is green and its base is `main`. One that is merged sooner lands in the branch before it and not on `main`. When the owner wants to merge several in a row, prepare those together.
- **GitHub's stacked pull requests (`gh stack`) are not used:** they rebase and force-push the branches above, which rewrites commits that were already read.

## The description

The title is the outcome, in the form of a [commit subject](git-commits.md#format). The description has these headings, in this order, from the [template](../../.github/pull_request_template.md), and fits on one screen:

| Heading              | Answers                                                                                                                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What and why**     | What the change does technically, and the problem it solves, for an engineer who has not followed the work. Its place in the sequence ("2 of 5 of ...") with a link to the plan                                              |
| **How to read it**   | The kind; the two or three files to open first and why; what can be skipped because it repeats. Any pattern that is new to the repository, with the rule that allows it                                                      |
| **What changed**     | One row per package, app or folder: what changed in it, files, lines of code, tests and documents. Then what was deleted                                                                                                     |
| **What could break** | The riskiest place and what a user would notice if it is wrong. How to undo it, and whether reverting is enough. Each [sensitive area](#sensitive-areas) touched, or "none"                                                  |
| **Evidence**         | What was verified and what is NOT RUN, the tests that failed before the code was changed and why, whether the user journey was demonstrated, and the verdict of the independent review, or "small, read again by the author" |

**Write the title and the description in normal technical English,** as one engineer explains a change to another. This replaces, for pull requests, the [plain words](decision-rights.md#informed-owner-decisions) used elsewhere with the owner.

- **The first paragraph is enough to know what the change does:** the component, its behavior before and after, and the mechanism of the change.
- **Use the established term:** query, bind parameter, enum, CHECK constraint, query plan, race condition. Never paraphrase one in everyday words, and do not explain the common ones. Explain only names that this repository invented.
- **Plain means direct, not simplified:** no filler and no needless abbreviations, but sentences as long as the thought needs.

| Not                                                        | But                                                                                                             |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| "A word from a fixed list stays as it was sent"            | "Bind parameters compared with an enum-like column (one with a `CHECK (... IN ...)`) are no longer substituted" |
| "The measurement keeps the state that a question asks for" | "The load benchmark runs each query with its original status filter"                                            |

It is not a list of commits: no internal codes without their meaning, no praise, no paragraph that the diff already says. Correct it when the pull request changes; a description that is not true of the diff is a High finding.

### Sensitive areas

The owner looks closely at these however small the change is, so the description names each one it touches: stored data and migrations; sign-in, permissions and privacy; money and paid calls; public contracts, such as the API description and package exports; a new dependency; CI, quality controls and agent rules; infrastructure; and what the [project page](../project/PROJECT.md#sensitive-areas) adds.

## When the owner comments

- Answer every comment on its thread: the commit that settles it, or your reasons for disagreeing. The owner resolves the thread.
- Corrections are new commits, never a rewrite of what was already read. A correction that would make the pull request a different change goes to the next one.
- **"I cannot follow this" is a defect of the pull request, not a question.** Do not only explain it in a comment: make the code plainer, or split it.
- A remark that would apply again is corrected in the rule or the lint too.
