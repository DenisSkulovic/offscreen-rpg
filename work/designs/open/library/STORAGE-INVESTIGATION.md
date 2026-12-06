# STOR-INV-1 | Physical text storage and versioning

**Standing:** owner-commissioned architecture investigation, 2026-12-06. Reopens [LIB-E2-D2](E2-CONSOLIDATED.md#6-remaining-decisions-and-qualification) and [DOM-E2-D3](../game-domain-decomposition/E2-CONSOLIDATED.md#5-remaining-decisions). The Story Play body store in [Wave VI CONVERGENCE](../../committee/first-playable/CONVERGENCE.md) §3.3 and §4 is affected. **In progress.** This is not a construction commission and does not select a replacement.

## Containment

- WVW-07/08/09 work that depends on body storage is held ([group index](../../../changes/open/wave-v-writer/README.md)).
- `@offscreen/text-versioning` is retained.
- Completed Wave V source, migrations, tests, branches and evidence are preserved.
- Unrelated authorized work continues.

## Question

Which physical representation of exact immutable text revisions best fits Offscreen's workloads? The workloads are long-running stories, thousands of documents, frequently edited supporting documents, retained intermediate agent revisions and drafts, exact history and forks.

The comparison must use realistic text and identical edit traces under each candidate.

Candidates:
- A: current full PostgreSQL bodies.
- B: Text Versioning v2.
- C: native Git.
- D: maintained delta or compression with PostgreSQL or object storage.
- E: hybrid arrangements.

Findings, measurements and the recommendation are written here when established.
