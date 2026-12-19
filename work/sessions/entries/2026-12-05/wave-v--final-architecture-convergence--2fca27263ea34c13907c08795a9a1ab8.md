# Wave V | Final architecture convergence (owner commission)

The owner selected the Wave V architecture direction:

- Stories, Story Play, Storyteller and Document Collections;
- Mastra files, tools and skills;
- AI SDK composition;
- PostgreSQL;
- Temporal per-step execution;
- no Campaign, Workspace, Workbench or Retrieval packages;
- Text Versioning retirement after a census.

Central custody recorded every decision's standing in the E2 candidates and produced [E2-RATIFICATION-CANDIDATE](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/E2-BASELINE-CANDIDATE.md).

**Changes beyond recording:**

- **WSP working-file key and revision semantics corrected:**
  - identity-keyed rows;
  - live-only path uniqueness;
  - a fresh id for every new document;
  - monotonic per-set revisions;
  - no row deletion while open.
- **Retained drafts specified** as immutable private snapshots taken at accepted settlement (`privateRetain`).
- **Documents at hand specified:** written only in the accepted publication transaction.
- **Locator convention verified in Mastra 1.82.0 source:** 1-based line, 1-based UTF-16 column; provider `grep` returns 0-based UTF-16.
- **AUTHZ consolidated amendment prepared:** E1 §2 offer plus three exact edits for V1 and draft-scoped children. Not applied.

**Flagged, not resolved:**

- The `agent-core` strict-schema amendment for FND-D1.
- The CAM-D3 financial-clearance contract gap in USG/ENT.
- Payload custody of read observations.
- WSP-E2-D5.

**Evidence:** docs only; links and anchors checked; docs-health reports nothing for the changed files. Native, distributed and creative qualification NOT RUN.

## Independent defense corrections (2026-12-05)

The verdict was favorable. Eight bounded findings were dispositioned in E2-RATIFICATION-CANDIDATE §8:

- discard keeps rows, with a `path_occupied` refusal;
- per-area candidate and scratch views;
- scoped references and read observations;
- WSP-E2-D5 selected;
- working and draft bodies as text columns, inserted into `document_body` at publication;
- a Usage same-transaction seam offered, from source inspection of `inspectOperation`, `lockFinance` and the dispositions;
- tool-schema correction: the no-defaults rule is in `local-tool.ts`, not in the ratified `agent-core.md`;
- construction reordered, with Stories and Storyteller before Story Play.

`agent-core` amendment offers were prepared. Paid publication and terminal abandonment are held. Docs only; NOT RUN.
