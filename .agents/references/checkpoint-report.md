# Checkpoint report | what the owner is told, unasked

**Owns:** what the coordinating session reports to the owner at a checkpoint. **Does not own:** the description of a pull request ([pull requests](../rules/pull-requests.md#the-description)), a request for a decision ([decision briefing](decision-briefing.md)), or a subtask's verification record ([planning](planning.md#subtask-verification-record)).

**Keep the owner aware of the blast radius, unasked.** The owner does not read the code, so the work must be visible from several dimensions. At every checkpoint (a lane or merge joined, a decision requested, a session ending, and whenever the owner asks for status) report in plain language:

- the areas touched: each package, app, tool or infrastructure unit, and what changed in it;
- the scale: lines added and removed per unit and per file type (source, tests, documentation, SQL, configuration), from `git diff --numstat` against the merge base, with generated files (snapshots, fixtures, lockfile, suppressions) separated from hand-written ones;
- the shape: the folder and file tree of each touched unit, with every file's size, kind, status (new, changed, moved, deleted) and purpose, so the owner can see the structure without opening the branch; for a large change, give it as a browsable page;
- what was deleted, which contracts between units or persisted data changed, and the riskiest piece. A few test counts are not a status report.
