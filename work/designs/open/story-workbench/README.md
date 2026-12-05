# DWB-D01 | Developer Story Workbench

**Standing (2026-12-05):** prepared by central coordination for [Wave VI](../../committee/first-playable/README.md). Designer assignment pending owner. Not launched, frozen, defended, ratified or commissioned. No source, grant or data access is authorized.

## Target

A highly transparent development surface for a story, in the style of a coding-agent interface: committed story collection by edition, explicitly authorized adopted references, current working files, scratch, retained drafts, file diffs against the committed base, tool calls and results, provider-supplied reasoning summaries where they exist, explicit creative plans, skills used, child research runs, execution state, token and cost diagnostics, and the exact selected publication changes, with live updates. Functional and verbose, not polished.

## Questions

- **Authorization:** dev inspection is a separate, audited grant, not implied by story ownership, and not a bypass of writer-private disclosure for ordinary owners (decision D-2; Tier C in [ai-engineering-and-investigation](../../../../docs/product/admin/ai-engineering-and-investigation.md)). Environment gating; audit of every read.
- **Inspection read model:** what Story Play, working custody (WVW-07), publication (WVW-08), Agents outcome records and Usage already persist versus what must be recorded (tool call/result log, step records; CF-4). Private payload custody: no bodies in Temporal history; reads come from PostgreSQL owners.
- **Retention:** working bodies are cleaned after affirmative settlement (WSP-E2-D3); propose a bounded dev retention or inspection-before-cleanup without silently changing the selected cleanup (CF-5).
- **No hidden chain-of-thought:** show only what the provider returns as summaries and what the writer writes explicitly; show missing instrumentation as unknown.
- **UI:** route group under `/dev/stories/[id]`, file tree by area, diff view, timeline, live preview pane; placement as a separate web feature package. Live data from LWP's dev tier.
- **Controls:** the opening Start for a held launch (step 10) and nothing that bypasses admission, funding or publication.

## Coordination

LWP (event model, dev-tier previews), CAM/Story Play and working custody (reads, retention), DUR (attempt/step identity, usage), AUTHZ (grant), Usage (cost reads), FSX (shared shell and navigation).
