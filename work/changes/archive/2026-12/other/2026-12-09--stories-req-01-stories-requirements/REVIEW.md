# STORIES-REQ-01 | Review record

Stable finding IDs and current dispositions for [this Change](CHANGE.md). The verdict stays bound to its reviewed revision.

## Review 01: verdict as issued

- Repository: DenisSkulovic/offscreen-rpg
- Integration branch: main
- Baseline: 19de59dea94e7cfa9ff44dc8225451f96a23abbe
- Reviewed candidate: 863316323020d78c4fadc5473a5b1bea979b0509
- Reviewer: dedicated ChatGPT planner
- Date: 2026-12-09
- Verdict: REVISE, focused correction only

The package boundary, canonical document placement, principal functional coverage and documentation-only footprint are accepted.

**H01 — Requirements versus mechanisms**

Express the enduring required properties independently of today's implementation.

In particular, distinguish stable identity from deterministic ID derivation; immutable captured configuration from the current pointer representation; revocation serialization from specific SQL lock modes; stable aliases from title-based derivation; origin provenance from physical revision-1 storage; reliable replay equality from its current digest fast path.

Retain actual public and persisted compatibility obligations and explicitly selected technical policies. Do not silently authorize changing them. Place implementation descriptions in the README or existing design owner where useful.

**H02 — Privacy, erasure and retention**

Retain the confirmed finding that Stories stores applicable private text outside the reach of Story Play erasure.

State that ordinary historical records are immutable, subject to separately authorized erasure and retention obligations. Erasure must reach every applicable copy, preserve permissible recovery and financial evidence, disclose an honest gap and prevent resurrection.

Do not establish permanent receipt retention, a new deletion right, an invoking authority or a new retention period without accepted policy.

Do not select a storage implementation. In particular, Stories must not acquire a reverse dependency on Story Play merely to reuse its content store.

Correct the stale whole-story deletion claim in CONVERGENCE §4.3: the current implementation does not provide whole-story deletion; its selected authority and mechanism remain unresolved. Preserve the storage rationale and actual erasure guarantees.

The player-data-lifecycle activation gate remains binding.

**H03 — Participation and revocation**

Express the required authority and serialization properties rather than claiming that every participant read takes a share lock. Account for readCurrentParticipant and its later authoritative effect fence.

Link the accepted AUTHZ requirement for invalidating affected unfinished execution after revocation. Distinguish the Stories membership operation from the cross-package execution-fencing obligation. Do not claim that member-row mutation alone proves the complete guarantee.

**Medium corrections**

- Record the cross-story concurrent save receipt-key race as a source-derived hypothesis. Verify the source path, but do not change code or launch a broad test campaign.
- Correct source-withdrawal realization: Collections withdrawal and its fan-out are selected future work, not an installed operation. Preserve ordinary frozen adoption and distinguish legal/security withdrawal.
- Keep the discovery-index observation as a performance lead, not a new selected objective.
- Remove temporary candidate standing and unnecessary realization details from the permanent requirements document.

**Canonical reconciliation**

Add concise links and necessary clarifications to the existing technical authorization/privacy owner, subject to verified ownership. Do not copy the full Stories requirement set there.

Coordinate the profiles-and-settings realization correction with STO-REQ-01. Do not overwrite that agent's work. If coordination cannot be completed immediately, return the exact edit to its owner as an explicit transferred obligation.

Preserve intended archive, finish, deletion, configuration editing and participation capabilities. Do not commission or implement them.

## Dispositions (author, awaiting focused confirmation)

| ID             | Disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H01            | Corrected. Requirements state stable identity, immutable revisions with one current revision, serialized changes, stable aliases, a once-recorded origin and complete-intent replay equality. Derivation, the pointer, lock modes, slugging, revision-1 storage and the digest moved to the README "How the requirements are realized". Compatibility obligations and the WVW-04 lock-order policy are kept and labelled.                                              |
| H02            | Corrected. Immutable history is subject to separately authorized erasure and retention. The erasure invariant (all copies, permitted evidence, honest gap, no resurrection) is `(not built)`, with no storage choice and no dependency on Story Play. Authority, deletion, receipt retention and period stay under Needs clarification behind the gate. The receipt "never expire" statement is removed. CONVERGENCE §4.3 is corrected; the storage rationale is kept. |
| H03            | Corrected. Revocation is stated as an ordering property; the snapshot check may scope reads only, with the authoritative check in the effect transaction. The AUTHZ execution invalidation is linked and assigned to Story Play; the set states that a membership change alone does not prove it.                                                                                                                                                                      |
| M (race)       | Recorded in the README as a source-derived hypothesis. Path verified: `saveConfiguration` locks only its own story root, and `insertReceipt` uses `ON CONFLICT DO NOTHING` on `(actor_user_id, action, key)`, then throws. No code or test changed.                                                                                                                                                                                                                    |
| M (withdrawal) | Corrected: the Collections withdrawal and its fan-out are selected future work; ordinary frozen adoption is kept; legal and security withdrawal is distinguished.                                                                                                                                                                                                                                                                                                      |
| M (index)      | Kept as a README performance lead; no objective selected.                                                                                                                                                                                                                                                                                                                                                                                                              |
| M (standing)   | Candidate standing and realization details removed from REQUIREMENTS.md.                                                                                                                                                                                                                                                                                                                                                                                               |
| Reconciliation | AUTHZ and privacy owner: two linking sentences, with ownership verified (no other open branch edits the file). The profiles-and-settings edit is transferred to STO-REQ-01 ([CHANGE handoff](CHANGE.md#handoff)). Intended capabilities are preserved, not commissioned.                                                                                                                                                                                               |

## Review 02: focused confirmation as issued

- Repository: DenisSkulovic/offscreen-rpg
- Integration: main
- Inspected baseline: 19de59dea94e7cfa9ff44dc8225451f96a23abbe
- Reviewed candidate: 4768086eabdc2aebf40ac3168d36009053a9635a
- Reviewer: dedicated ChatGPT planner
- Date: 2026-12-09

Verdict: ACCEPT WITH MINOR CORRECTIONS.

H01, H02 and H03 are closed. All Medium dispositions and the transferred STO-REQ-01 obligation are accepted. The package requirement set adequately establishes the initial canonical target without selecting unresolved policies or modifying executable behavior.

L01: CONVERGENCE §4.3 unnecessarily claims that every Stories and Story Play foreign key is RESTRICT. CONVERGENCE itself describes a NO ACTION content ancestry foreign key. Replace that sentence with:

“Story-scoped erasure of Story Play content is a bounded single transaction. Whole-story deletion is not provided by the current implementation; its authority and mechanism remain unresolved behind the player-data-lifecycle gate.”

No further review iteration is required for this exact minor correction.

| ID  | Disposition                                                 |
| --- | ----------------------------------------------------------- |
| L01 | Applied verbatim to CONVERGENCE §4.3. No further iteration. |
