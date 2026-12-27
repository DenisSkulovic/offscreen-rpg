# Hand-off notes | continuity of owner intent and decisions

**Owns:** how unfinished work is handed to a fresh session or another agent, so that the owner's intent, constraints, doubts and decisions survive. **Does not own:** specifications, issues or permission to implement.

## When and where

- **Only on an unfinished hand-off:** an interrupted task, a switch of session or agent, or an owner decision, constraint or doubt that no issue or specification holds yet. Finished work leaves its state in its issue, the specifications and Git.
- **As a comment on the GitHub issue it belongs to.** Work without an issue gets one first. A correction is a new comment. No log of sessions is kept in the repository.
- **The repository is public.** Never write credentials, tokens, provider payloads, personal data, unrelated personal context or transcripts.
- **Write it at the hand-off,** not when the context is nearly full. Without write access, put the text in the hand-off message and say it was **not saved**.

## What it says

- **Owner input:** what the owner asked for or argued, apart from any agent's interpretation, with the negative constraints ("not now", "not this way"), the reasons, and the ideas that were not chosen. Quote a short phrase when its wording matters.
- **Decision state:** decided, proposed, rejected, put off or open, and who decides. An agent's recommendation is not the owner's approval.
- **Work and evidence:** the branch, the commits, the checks actually run with their revision and limits. If nothing ran, say so.
- **Next step:** what a fresh agent does or avoids.

Prefer useful detail to artificial shortness, and link maintained documents instead of copying them. Never invent times.

## Authority

A hand-off note records history and authorizes nothing: no code, provider call, spending, migration, release or deployment. When the owner accepts a lasting rule, requirement or code change, update its maintained owner too, so nobody has to extract a binding rule from a comment.

## Resuming

Read the issue and its latest comments, then check their premises against the source. For a focused known task, read older comments only when earlier intent matters.
