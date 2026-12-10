# Session minutes | continuity of owner intent and decisions

Session minutes keep the owner's consequential technical thinking available across context limits, client switches and agent handoffs. That thinking includes intent, constraints, doubts, decisions and next steps. Minutes are a **record**: they say what was discussed and decided. They are not a specification, an issue or permission to implement. This rule applies to every agent working on the repository.

## When to write

- **One logical log per local day (Europe/Vilnius)** with meaningful repository work or planning. It is made of independent, immutable entries:
  - path: `work/sessions/entries/YYYY-MM-DD/<scope>--<episode>--<id>.md`;
  - scope and episode: lowercase alphanumeric slugs separated by hyphens, never with a double hyphen;
  - id: a random 32-character lowercase hex UUID, allocated once per episode or handoff.
- **One file per episode.**
  - A new substantive episode creates a new file. Never edit a shared daily file.
  - Retrying the same episode reuses the same path and exact bytes. A different payload at an existing identity is a conflict, not an overwrite.
  - A correction is a new entry that references the earlier identity.
  - The date is the day of the discussion, not the commit. Give the exact time only when known; filename order is not causality.
- **Write as you go, not when the context is nearly full.** Update the minutes at the next safe opportunity after any of these:
  - a significant owner message, decision or change of priority;
  - an accepted or rejected architecture, or a design objection;
  - an investigation finding or an implementation outcome;
  - a meaningful unresolved problem.

  At an interruption, handoff, the end of a substantial session or a move to a new session, do a final continuity pass. Do not log greetings, typo fixes, individual tool calls or empty days.

- **Extract every distinct point from a long owner message.** Keep:
  - negative constraints ("not now", "not this way");
  - the owner's reasons;
  - proposed future work that was not chosen;
  - concerns about agent behavior;
  - the difference between near-term and long-term goals.

  Record disagreements and rejected alternatives as well as agreements. Quote a short phrase when its wording carries a distinctive requirement. Never paste a whole conversation.

## What an entry records

- **Owner input and rationale:** what the owner asked for or argued, kept separate from any agent's interpretation.
- **Decision state:** Owner direction, Agreed, Proposed, Rejected, Deferred, Replaced or Open, with the owner of any pending decision. An agent recommendation is not owner approval.
- **Engineering substance:** the accepted state of the selected increment, significant alternatives and trade-offs, risks and constraints, relevant paths, and what was explicitly excluded.
- **Actions and evidence:** links to documents, issues and commits actually created, and checks actually run, with revision and limits. If nothing ran, say so. A source read is not runtime evidence.
- **Next handoff:** what a fresh agent should do or avoid, and the smallest meaningful next question.

Prefer useful detail to artificially short minutes, but link maintained documents rather than copying them. Never invent timestamps.

## Authority

**Minutes record history; they hold no authority.** These keep their own roles:

- the owner's active directions;
- the maintained specifications and approved design proposals;
- the issue records;
- the source code and current verification.

An idea in the minutes never authorizes code, provider calls, paid tools, migrations, releases or deployments. A rejected or proposed option does not become a requirement because it was written down.

When the owner accepts a lasting rule, requirement or code change, update its maintained owner or issue record too. The minutes keep the rationale and a link, so future agents never have to extract binding rules from them. A later reversal is a new entry that links the new authority. Label reconstructed minutes with their source and uncertainty.

Never write credentials, tokens, provider payloads, unredacted personal data, unrelated personal context or transcripts into Git. Keep entries about repository engineering, and respect concurrent edits in the working tree.

## Reading and writing access

- **Fresh substantial session:**
  - Read the [sessions index](../../work/sessions/README.md) and the latest relevant date, plus the [roadmap](../../ROADMAP.md) and [queue](../../work/QUEUE.md) as needed.
  - For a focused known task, start from its issue and read minutes only when earlier intent matters.
  - Never preload the whole archive.
- **During work:** create your own entry when documentation edits and Git writes are authorized.
  - Do not edit the stable session index for ordinary episodes.
  - Unrelated minutes never block a design, issue or review handoff. Include your entry in the handoff when that is safe; otherwise deliver it and say it is not yet saved.
  - Never stage another agent's notes. Shared records follow the [Git lifecycle](git-lifecycle.md#shared-records).
- **Read-only or no write access:** put the proposed entry in the handoff and state clearly that it was **not saved**. The next authorized agent applies it. A rule cannot grant missing tool permissions.
- **Before switching sessions or agents:** make sure the important directions, decisions, open items and links are in the minutes, or tell the owner what is unrecorded.

**Finding entries.**

- List `work/sessions/entries/<date>/` and read the relevant entries. Do not rely on a manually maintained index.
- `git show <ref>:<path>` reads an entry from another revision.
- A read-only GitHub agent lists the date directory the same way.
- Log all meaningful work, not only work that produced an issue record.
