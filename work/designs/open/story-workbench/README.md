# DWB-D01 | Developer Story Workbench

**Standing (2026-12-05):** explicitly owner-launched as [Wave VI](../../committee/first-playable/README.md) Track 4, jointly investigated with LWP-D01, separately recorded. [E1 candidate](E1-DRAFT.md) initially inspected at `e17001ae3cb10fd05d32662a259ec2ea894d6016`, reconciled at `f310273bb39955b15c6e6c74e8ae025cf7731ba2`. Not frozen, defended, ratified or commissioned. No source, grant or data access is authorized.

## Target

A highly transparent development surface for a story, in the style of a coding-agent interface: committed story collection by edition, explicitly authorized adopted references, current working files, scratch, retained drafts, file diffs against the committed base, tool calls and results, provider-supplied reasoning summaries where they exist, explicit creative plans, skills used, child research runs, execution state, token and cost diagnostics, and the exact selected publication changes, with live updates. Functional and verbose, not polished.

## Why it matters

The workbench is how the owner observes the Storyteller's **creative behavior**, not just a coding-agent look-alike: whether it reads character documents, invents lore instead of investigating existing lore, retrieves unnecessarily, loads irrelevant skills or rewrites half the corpus every turn. **Priority:** tool calls, file changes, selected publications, research delegation, context consumption and cost before sophisticated streaming effects. Recommended to share one designer with [LWP-D01](../agent-streaming/README.md) for the first evolution; responsibilities and records stay separate. The owner gives explicit UX direction.

## Questions

- **Authorization:** dev inspection is a separate, audited grant, not implied by story ownership, and not a bypass of writer-private disclosure for ordinary owners (decision D-2; Tier C in [ai-engineering-and-investigation](../../../../docs/product/admin/ai-engineering-and-investigation.md)). Environment gating; audit of every read.
- **Inspection read model:** first inventory what Agents outcome records, Temporal history, Models, Usage, working-file receipts (WVW-07) and publication (WVW-08) already record; only then propose additional records (CF-4). No second event-sourced execution system is presumed. Private payload custody: no bodies in Temporal history; reads come from PostgreSQL owners.
- **Retention:** [owner historical retention direction](HISTORY-RETENTION-DIRECTION.md) and [evidence convergence round 2](E1-EVIDENCE-CONVERGENCE.md) supersede the dev-only short-lived capture recommendation. Preserve complete historical checkpoints and meaningful production creative evidence, separate from ordinary WSP-E2-D3 affirmative working cleanup. Exact policy and owner seams remain open (CF-4/5; H-DWB-01).
- **No hidden chain-of-thought:** show only what the provider returns as summaries and what the writer writes explicitly; show missing instrumentation as unknown.
- **UI:** route group under `/dev/stories/[id]`, file tree by area, diff view, timeline, live preview pane; placement as a separate web feature package. Live data from LWP's dev tier.
- **Controls:** the opening Start for a held launch (step 10) and nothing that bypasses admission, funding or publication.

## Coordination

LWP (event model, dev-tier previews), CAM/Story Play and working custody (reads, retention), DUR (attempt/step identity, usage), AUTHZ (grant), Usage (cost reads), FSX (shared shell and navigation).

**Current candidate (2026-12-06, corrected R1 §16):** [E2 consolidated candidate](E2-CANDIDATE.md), produced by [central Wave VI convergence](../../committee/first-playable/CONVERGENCE.md). Earlier E1 records remain provenance; where they conflict, E2 and the convergence record control. Not ratified or commissioned.
