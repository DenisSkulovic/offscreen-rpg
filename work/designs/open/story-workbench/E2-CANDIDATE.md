# DWB-D01 | E2 consolidated candidate — Developer Story Workbench

**Standing:** central convergence 2026-12-06, basis `main` `d55b89ac9`. Supersedes [E1](E1-DRAFT.md) §4 (by [owner direction](HISTORY-RETENTION-DIRECTION.md)) and resolves H-DWB-01 through [central convergence](../../committee/first-playable/CONVERGENCE.md) §3; evidence and retention §7; experience and authority §8. Not ratified or commissioned.


> **R1 corrections (2026-12-06, after independent review):** Content rows are scoped per story (C10). No numerical retention before measurement (C9). Audit per stream session and detail read (C15). See [CONVERGENCE §16](../../committee/first-playable/CONVERGENCE.md#16-r1--response-to-the-independent-review-2026-12-06); §16 controls where it differs below.
## Selected
- Full coding-agent-style inspector: current and historical attempt selection, file tree across areas, exact revisions, diffs, timeline, tool details, research children, model context, usage, publication changes, honest coverage labels.
- Intermediate working revisions come from `story_play_working_revision` (exact at commit); no separate diagnostic copy mechanism.
- Authority: non-production allowlist + per-story designation, audited, read-only (OD-W6-3).

## Physical footprint (proposed)
```text
apps/web/app/(authenticated)/dev/stories/[storyId]/page.tsx    NEW
packages/web/story-workbench/                                  NEW feature package
packages/web/document-viewer/                                  NEW shared presentational viewer (with PLIB)
packages/domain/story-play/src/inspection/**                   NEW dev projections, designation, audit
apps/api/src/modules/dev-stories/                              NEW controllers
```
