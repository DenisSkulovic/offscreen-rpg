# DWB-D01 | E2 consolidated candidate — Developer Story Workbench

**Standing:** central convergence 2026-12-06, basis `main` `d55b89ac9`. Supersedes [E1](E1-DRAFT.md) §4 (by [owner direction](HISTORY-RETENTION-DIRECTION.md)) and resolves H-DWB-01 through [central convergence](../../committee/first-playable/CONVERGENCE.md) §3; evidence and retention §7; experience and authority §8. Not ratified or commissioned.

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
