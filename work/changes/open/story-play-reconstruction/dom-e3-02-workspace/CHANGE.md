# DOM-E3-02 | One working-edit transaction and bounded retrieval

**Standing:** PROPOSED DRAFT; construction planning in parallel with focused design confirmation by owner direction 2026-12-08. No task is commissioned or declared Ready. Design source `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; bind the reviewed/ratified corrected candidate and current main at the plan review. Branch `change/dom-e3-02-workspace`; target `implementation/story-play-reconstruction` (proposed, create only after commission).

**Outcome:** Consolidate provider edit/discard transaction and retire one-area grep wrapper; add H01 snapshot predicate and reuse exact cancellation primitive for H02.

**Scope and exclusions:** Working filesystem/discard/grep and focused exclusive tests only; preserve Mastra provider, exact receipt/CAS/effect semantics and bounds. Shared fixture runGrep owned by 00.

**Dependencies:** T01/T02 independently author; T03 joins after 00 runGrep and T02 source; H01 locking fences owned by 03, H02 uses existing statementCanceller. [Group register](../README.md) owns source/acceptance edges, shared files, dispatch and branch custody. No runtime exposure, provider calls, migrations, new dependencies or unassigned Changes.

**Route:** [TASKS](TASKS.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). Read only selected card and named anchors. Design authority: [E3](../../../../designs/open/game-domain-decomposition/E3-STORY-PLAY-RECONSTRUCTION.md), [allocation](../../../../designs/open/game-domain-decomposition/E3-FILE-MAP.md). Direct shared fixture changes belong only to DOM-E3-00. Final path/export migration belongs only to DOM-E3-06. Semantic edits in this packet use current source paths except explicitly named private additions. Preserve current public interfaces until the coherent final integration, except explicit internal retirement and Models signature change. Do not retain obsolete implementations as compatibility paths.

**Scale:** Three cards, one meaningful transaction consolidation and 16 lines of gross removal. Estimates of edit effort are not test or cost receipts. Joint proof and actual footprint belong to the acceptance lead under the group register. Update actual owning README/technical references at the 06 integration; do not rewrite historical review/evidence. Record own actual diff, tests, limitations and receiving proof boundary; archive under the established lifecycle only after the assigned Change gate is satisfied.
