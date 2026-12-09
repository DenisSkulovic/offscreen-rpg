# AEH-D02 | Independent design review, pass 01

**Verdict: REVISE.** The central direction is strongly supported, but the candidate is not ready for activation. There are 6 High findings (H01–H06) and 7 refinements (M01–M07).

## Identity and evidence

- **Date and reviewer:** 2026-12-09. Independent reviewer (ChatGPT, read-only GitHub). Persisted by the local custodian from the owner-supplied review text.
- **Revisions:** repository `DenisSkulovic/offscreen-rpg`. Integration baseline `c261975110bb07c2f7796b2bd25c3385c97ab659`. Reviewed candidate `919c8eaca5176bb201c868c5a072c1780418f205`, which is one commit ahead and changes only the three declared design files.
- **What was inspected:** the complete candidate dossier and proposed entry file; the current root instructions; the task-execution and packet-design procedures; `code.yml`.
- **Reviewer limits:** some baseline instruction output was truncated. The local specimens were not inspected and the mechanical checks were not run. The final rule bodies did not yet exist.

## Assessment of the diagnosis

- **Supported:** simplification requires disproportionate approval (with nuance: the existing rules already allow ordinary implementation decisions); contradictory complexity severity; file-oriented decomposition (as a structural risk); excessive retirement proof obligations (although legitimate guarantees still matter); accumulated, overlapping harness instructions; excessive process documentation.
- **Confirmed:** the mechanical diagnostics are optional, and `code.yml` runs neither the quality audit nor Knip.
- **Plausible, causal history not established:** design convergence keeps too much generality.
- Historical causal claims must stay hypotheses.

## Findings

- **H01. Simplification authority must protect guarantees, not historical implementation choices** (D1, D5, construction rules 4–5).
  - "A seam requires two real implementations" is too absolute: necessary security, transaction, dependency and ownership boundaries may have only one.
  - "Do not duplicate validation" conflicts with legitimate enforcement at several trust boundaries.
  - "No capability without a current consumer" could delete intended capabilities or production safeguards.
  - Correct principle: one authoritative fact, with multiple enforcement points only where necessary.
  - Flag what is unnecessary for the authorized outcome or its guarantees, not everything that was not explicitly requested.
- **H02. The retirement rule could authorize loss of indispensable safety proof** (D6).
  - The blanket production-gap deferral is too broad. The RH08-05 cancellation and recovery defects show why.
  - Required disposition:
    - obsolete behavior: remove it and its tests;
    - required guarantee already proved by the successor: reuse that proof;
    - indispensable proof missing: transfer the smallest meaningful witness before acceptance;
    - successor violates a guarantee: correct it before acceptance;
    - optional or unrelated gap: ordinary severity.
- **H03. The count-based ratchet does not detect magnitude regressions** (D4, §4, §8, rule 7).
  - Complexity 35 → 72, violation swaps and file splitting may all pass.
  - Keep the native ratchet, and make magnitude visible with existing tools.
  - Distinguish what is blocked, what is visible and what is review-only. No bespoke platform.
- **H04. The gate can be weakened through its own configuration.**
  - A branch could change thresholds, exclusions, the parser or the gate command.
  - Product Changes must not modify their own acceptance controls; only authorized tooling Changes may.
  - Enforce this at join and in CI against the actual target, not through Claude-only prompts.
  - Specify how CI gets the target revision (the default checkout is shallow).
  - Do not claim absolute prevention without remote enforcement.
- **H05. Mechanism ownership needs a concrete concurrency contract** (D3).
  - Keep explicit concurrent-write boundaries, shared-resource ownership, verified anchors and callers, consequential algorithms, tests and stop conditions.
  - Outcome cards must not become vague.
- **H06. Consolidation is not yet demonstrated preservation** (D7, §5).
  - Consolidate authority, not file count.
  - Merging ten conditional planning references into one mandatory document may increase load.
  - The candidate links to `planner-investigation-standard.md` while proposing to delete it.
  - Routes must survive for repository health, undertakings, roles, client adapters, and integration versus qualification.
  - Loading and preservation must be shown before activation.
- **Refinements:**
  - M01: do not classify every redundancy as High.
  - M02: one decision authority does not mean one enormous dossier.
  - M03: Knip findings are evidence, not deletion authority.
  - M04: keep scrutiny of the test footprint.
  - M05: the 150-word card limit is a default.
  - M06: judge the structure behind diagnostics; do not merely repeat them.
  - M07: the evaluation must measure the retained system, concepts, interface depth and change amplification, not files touched.

## Disposition in revision 2 (custodian)

| Finding | Where it is resolved                                                     |
| ------- | ------------------------------------------------------------------------ |
| H01     | Candidate rules 4–5 and "Who decides"; D1; the §2 categories             |
| H02     | Candidate rule 8; D6 table                                               |
| H03     | §4 tiers; §8 rows 2–3                                                    |
| H04     | §4 integrity; §8 row 4                                                   |
| H05     | D3                                                                       |
| H06     | §5 rewritten; candidate routes; §8 route row; activation step 4          |
| M01–M07 | D2; D5; candidate rule 7; §4 tier 2; D3; candidate Review; §8 evaluation |
