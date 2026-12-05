# Wave V | Final architecture convergence (owner commission)

The owner selected the Wave V architecture direction:

- Stories, Story Play, Storyteller and Document Collections;
- Mastra files, tools and skills;
- AI SDK composition;
- PostgreSQL;
- Temporal per-step execution;
- no Campaign, Workspace, Workbench or Retrieval packages;
- Text Versioning retirement after a census.

Central custody recorded every decision's standing in the E2 candidates and produced [E2-RATIFICATION-CANDIDATE](../../../designs/committee/domain-wave-v/E2-RATIFICATION-CANDIDATE.md).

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
