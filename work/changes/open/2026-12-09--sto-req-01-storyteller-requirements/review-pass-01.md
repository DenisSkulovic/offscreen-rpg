# STO-REQ-01 | Independent documentation review 01

Date: 2026-12-09. Reviewer: ChatGPT, independent of the candidate author. Repository DenisSkulovic/offscreen-rpg; branch `change/sto-req-01-storyteller-requirements`; exact candidate `fe75a615b1cd5a97a7241bec332abb71b8ff760d`; baseline `main` `19de59dea`. Verdict: **REVISE, narrowly scoped documentation corrections.** The overall requirements direction, package boundary and documentation arrangement are accepted. Recorded by the candidate author as received; findings are not reinterpreted. Severity labels were not stated in the verdict.

## Documentation corrections

1. Promote the complete accepted WriterFacingSettingsV1 contract from CONVERGENCE §5 into the Storyteller README as the canonical package-owned public/persisted schema contract. Include all five optional fields, allowed policy values, selected bounds, closed/NUL-free semantics, and absence meaning no direction. Preserve Stories ownership of campaign permissions, effective resolution and configuration capture.
2. Correct absolute deletion prohibitions. Ordinary profile operations never rewrite immutable history or physically delete pinned content. Exceptional lawful erasure, account closure and security withdrawal remain unresolved platform obligations, not prohibited capabilities or authority for deletion now.
3. Correct built-in publication semantics throughout: unchanged content can produce a new release record without a new profile revision; exact historical release replay succeeds even after a newer release; only an unrecorded sequence at or below the maximum is stale. Same sequence with divergent identity conflicts.
4. Qualify copy replay: replay survives source unsharing, revocation and archive, provided the actor remains authorized for the copied result. Preserve the distinction from fresh source authorization.
5. Correct the profile body limit to nonblank well-formed content of at most 8192 UTF-8 bytes. No minimum of 1 KiB.
6. Separate required outcomes from selected mechanisms: coherent authorization cutoffs, concurrent-write correctness, exact heads and bounded stable pagination are requirements. Current root locks, head queries, keyset cursors and identity derivation belong in realization or selected design description.
7. Preserve the trusted continued-use boundary: an authorized story pin grants no direct profile-source read, arbitrary reuse or editing right. Reference the selected technical authorization contract rather than duplicate it.
8. Clarify operator publication custody, immutable release attribution, atomic per-profile publication, integrity refusals, exact unknown-commit reconciliation, and no implicit activation. Preserve the existing inert reusable skill-version residue after failed profile publication; no batch-wide atomicity requirement.
9. Correct the Storyteller STATUS row if its ownership is free. Reconcile only the exact affected statement, preserving unrelated status and the unproved creative-quality/long-horizon-memory standing.
10. Provide the Agents owner with the exact stale STO-E2-Q1 evidence sentence and replacement wording. Do not overwrite another active owner's technical documentation. Historical native PASS is not current-source or joint acceptance.

Reduce redundant dossier wording where the new canonical owners now suffice. No new document hierarchy.

## Accepted engineering directions

- Profile save uses full-content replacement semantics, not an implicit PATCH mechanism. Preserve existing behavior; document that future editors must submit the complete intended revision.
- Member target verification belongs at an existing verified-account boundary. No new identity store or generic ACL system.
- Retain legitimate Story Play read-only joins provisionally; do not add repository wrappers merely to hide SQL.
- Keep optional portrait capability. Do not implement media handling now.
- Retention, exceptional erasure and takedown remain platform-level unresolved obligations.
- Do not invent capacity targets or new quotas.

## Release

One corrected documentation candidate, then focused confirmation. No join to main before confirmation. No production code, tests, migrations, runtime configuration, provider calls or infrastructure changes.
