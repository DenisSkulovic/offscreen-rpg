# Daily repository session minutes

**Purpose:** Preserve the owner's consequential technical thoughts, intent, constraints, doubts, decisions and next steps across model context limits, chat switches and coding-agent handoffs. **Scope:** ChatGPT, Claude Code, Cursor and any other agent helping develop this repository. This is the durable **conversation/decision history**, not another technical specification, a code Change, or permission to implement.

## Trigger: capture substantive work while it happens

For **each local day (Europe/Vilnius) with meaningful repository work or planning**, maintain one logical journal, partitioned into independently owned immutable entries at `work/sessions/entries/YYYY-MM-DD/<scope>--<episode>--<id>.md`. Use lowercase alphanumeric hyphen-separated scope and episode slugs (no double hyphens), and a stable random 32-lowercase-hex UUID identity allocated once per episode/handoff. A new substantive episode creates a new file, not a shared daily-file mutation. Retrying the identical episode uses the same path and exact bytes; a different payload at an existing identity is a conflict, not an overwrite. Corrections create a separate entry referencing the prior identity. The day is the actual local discussion day, not the commit day. Include exact occurrence time only when known; filename order is not causality. Do not copy entire transcripts.

**Compatibility:** existing `work/sessions/YYYY-MM-DD.md` and `docs/history/minutes/` remain readable. Preserve their bytes and any in-flight authorized old-format notes; do not rename, consolidate, regenerate or delete them during this cutover. New assignments use entries. The committed reader includes both legacy daily files and new entries for the same day. A legacy file must not block an independent entry. Historical references use full-SHA/path provenance where the target may move; append a correction rather than rewriting the historical record to claim newer evidence.

**Do not wait until a chat is almost full.** After a significant user message, decision, changed priority, accepted/rejected architecture, design objection, investigation discovery, implementation outcome or meaningful unresolved problem, update the day's minutes at the next safe documentation-edit opportunity. At an interruption, tool/agent handoff, end of a substantial session or new-chat transition, perform a final continuity pass. There is no need to log a greeting, typo fix, every tool call or an empty day.

When the owner gives a long, stream-of-consciousness request, **extract every materially different point** rather than summarizing away its qualifications. Especially retain negative constraints ("not now", "not this way"), the owner's _reason_ for a choice, proposed future work even if not chosen, concerns about agent behavior, and the difference between near-term and long-term goals. Record useful disagreements and rejected alternatives as well as final agreements. Preserve a short exact phrase when wording carries a distinctive requirement; don't paste a full conversation.

## What an entry records

- **Owner input and rationale:** what the user actually requested or argued, separated from an agent's interpretation or recommendation.
- **Decision state:** `Owner direction`, `Agreed`, `Proposed`, `Rejected`, `Deferred`, `Superseded`, or `Open`; name who owns any pending decision. An agent recommendation is not owner approval.
- **Engineering substance:** the selected evolution's accepted state, significant design alternatives and trade-offs, risks or constraints, relevant paths or sections, and which work is explicitly excluded. A bounded evolution may have an end state. Do not treat the minutes as a requirement to specify a comprehensive final architecture.
- **Action and evidence:** links to documents, Changes and commits actually created; tests **actually run**, with revision and limits. If no test was run, say so; don't claim an agent-only source read is runtime proof.
- **Next handoff:** what a fresh agent should do or deliberately avoid, and the smallest meaningful next question.

Use one heading per independently owned entry. Times are optional; never invent precise timestamps. A day may have many entries when decisions are substantial. Prefer **useful detail over artificially short minutes**, but concise linking over duplicating full technical contracts.

## Authority and freshness rules

**Minutes record history, not authority.** Active user directions, authoritative product/technical standards, approved design targets, `work/changes/README.md`, actual source and current proof retain their respective roles. The presence of an idea in minutes never authorizes coding, provider calls, paid tools, migration, release or deployments. Proposed/refuted options do not become requirements because an agent wrote them down.

When the owner _accepts_ a long-lived rule, specification or code Change, update the **owning permanent document or execution packet as well**; minutes retain the rationale and link. Do not make future agents extract binding invariants from hundreds of minutes. If a later discussion reverses yesterday's choice, **append a supersession/correction entry** and link the new authority; don't quietly erase history. Label reconstructed minutes and their source/uncertainty; don't manufacture quotations or pretend reconstructed notes were recorded in real time.

Don't write credentials, tokens, private provider payloads, unredacted personal data, unrelated life context or full chat transcripts into Git. Keep notes about repository engineering. Respect the working tree and any conflicting edits.

## Access and fresh-session behavior

- **At a fresh substantial repository session:** read the [sessions index](../../work/sessions/README.md), the **latest relevant date** and the current [roadmap](../../ROADMAP.md) / [Change queue](../../work/changes/README.md) as needed. For a focused known task, use the current owner/Change and read minutes only when earlier intent or rationale matters. Do **not** preload the entire archive by default.
- **During work:** create an owned entry when repository documentation edits and Git writes are authorized. Do not edit the stable session index for ordinary episodes. A substantive design/Change/review handoff must not be blocked by unrelated minutes or optional summary drift: include its new entry in the scoped handoff when safe, otherwise deliver the concrete entry and report its unpersisted state. Never stage another agent's notes. Preserve the existing per-target integration lock and scope guards. The reader is read-only and works from a single committed revision; check local/unpublished notes separately only when explicitly available and relevant.
- **When read-only or without write access:** supply a concrete proposed minutes entry in the handoff and state clearly it was **not persisted**; the next authorized agent should apply it. A rule cannot grant missing tool permissions.
- **Before changing chat/agent:** ensure the important owner directions, decisions, unresolved items and artifact links reached the day's minutes, or explicitly tell the owner what remains unrecorded.

**Discoverability:** root `AGENTS.md` points here and to the stable [session guide](../../work/sessions/README.md). Use `python3 scripts/repo-tools/session-notes.py list` and `python3 scripts/repo-tools/session-notes.py read --date YYYY-MM-DD` from the repository, optionally `--scope <slug>` or `--ref <commit-or-branch>`. A read-only GitHub agent lists the date directory and reads relevant entries, plus any legacy daily file; do not assume a daily file exists or rely on a manually refreshed index. Log all meaningful work, not just work that produced a `CHANGE.md`. Shared-summary ownership is governed by [Git lifecycle](git-lifecycle.md#shared-work-management-file-custody).
