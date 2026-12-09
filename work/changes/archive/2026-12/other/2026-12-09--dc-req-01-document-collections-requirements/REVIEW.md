# DC-REQ-01 | Review record

## Review 01 — CORRECTIONS REQUIRED

Reviewer: ChatGPT (independent). Reviewed candidate: `5e73f155ecfccb411082c1dfa4f5a457af97ea48`. Observed main: `2516cd02c92de1825e0207afa488399b22feb1c7`. Persisted unchanged below; disposition in [CHANGE.md](CHANGE.md#review-01-corrections).

> # DC-REQ-01 | Review 01 corrections
>
> Verdict: CORRECTIONS REQUIRED.
>
> Reviewed candidate: 5e73f155ecfccb411082c1dfa4f5a457af97ea48.
> Inspected main: 2516cd02c92de1825e0207afa488399b22feb1c7.
>
> The requirements consolidation and mechanism census are useful and substantially accepted in direction. Correct the following findings together in one documentation-only pass.
>
> ## H01 — Authorization and acquisition consistency
>
> README lines 18–23 and 46–50 contradict selected public-access policy by requiring named membership for every ordinary operation and adoption.
>
> Distinguish:
>
> - Current named ordinary access.
> - Eligible public current-head read-only access.
> - Retired-owner inspection.
> - Trusted managed access.
> - Frozen adopted access.
>
> Conceal missing and unauthorized private resources; do not make a publicly readable resource unavailable merely because the reader lacks membership.
>
> Preserve eligible authenticated public-source reuse/acquisition from LIB E1, subject to current public-head eligibility, applicable reuse rights and consuming-owner authorization. A stale public selection must not silently upgrade. Mark public acquisition as not built; named-only admission describes current realization.
>
> Qualify independent copying with current source eligibility, retirement restrictions, authenticated acquisition and applicable reuse policy.
>
> Evidence: security-and-trust-boundaries.md selected resource authorization; LIB E1 sections 2–4; LIB E2 section 1.
>
> ## H02 — Namespace and mutation integrity
>
> Restore the accepted observable requirements for:
>
> - Unique valid live paths and rejection of file/ancestor collisions.
> - No traversal or ambiguous path normalization.
> - Exact preservation of admitted well-formed text, including Unicode and newlines.
> - Fresh version identity after A→B→A, preventing stale-version ABA.
> - No implicit merge, silent overwrite or partial publication.
> - Explicit restoration with collision protection.
> - Metadata-only changes participate in version identity and stale-write protection.
>
> Reconcile LIB E1's exact-base requirement for multi-document batches with the current optional baseEdition schema. Independent single-document editing must remain possible without unrelated-document conflicts. If current source permits a broader baseless batch than the accepted contract, record it as a realization gap, not newly accepted intent.
>
> ## H03 — Incomplete retrieval
>
> Remove the universal requirement to return the deterministic prefix found so far.
>
> Require honest explicit incomplete coverage, valid authorized results, correct provenance and deterministic ordering/continuation where promised. Partial results may be returned when supported, but no universal guarantee of retaining partial results is selected.
>
> Distinguish ordinary requested pagination/result limits from incomplete examination of the requested search scope.
>
> Evidence: search/search.ts searchOnDemand and rankInSnapshot, particularly lines 707–710.
>
> ## M01 — Requirement classification
>
> Do not make chunk-local ranking, identical physical scoring mechanisms, universal writer serialization, no database access during preparation, or membership row locks permanent requirements.
>
> Express the required observable outcomes. Preserve current selected mechanisms and policies separately.
>
> Move search projections being derived rather than authoritative into the appropriate invariant.
>
> ## M02 — Operational guarantees
>
> State or link the required durability, uncertain-commit recovery, isolation, aggregate resource safety and database recovery guarantees.
>
> Keep existing qualification owners and explicitly unproved status. Do not invent new numerical production objectives.
>
> ## M03 — Bounds
>
> Label enforceable bounds as limits with selected policy values; distinguish them from objectives.
>
> Record undocumented query, pattern and mask limits as current implementation policies pending evidence.
>
> ## Engineering directions
>
> - No new latency or capacity SLA is selected.
> - Preserve erasure and withdrawal intent and its unresolved cross-owner decisions. Do not implement them.
> - Prefer the current direct structured grep route as the simplification candidate. The unused Mastra provider grep route is a retirement candidate, not an authorized deletion in this Change.
> - Preserve ordinary collection-management capabilities even when they have no current product route.
> - Preserve the mechanism census and inherited failure evidence.
>
> Record Story Play's direct Collections persistence queries as a concrete cross-package boundary issue to resolve in the subsequent simplification Change, coordinated with its owner.
>
> Persist this review in the existing Change packet under the normal lifecycle. Apply corrections in place, refresh main, reconcile relevant drift and publish the corrected candidate.
>
> Check the open Change index and required record discoverability under current repository rules.
>
> No source, schema, tests, configuration or quality-control changes. No expensive qualification. Do not join before focused confirmation.
>
> Return the corrected candidate SHA, concise correction receipt and any remaining material contradiction.

## Focused confirmation — ACCEPT

Reviewer: ChatGPT (independent). Accepted candidate: `645ec1fa80982db8d98c6b38e901f3784072ba96`. Observed main: `d332844823a96e523e76d755a2adc92ea528e52a`. Persisted unchanged below; both closure corrections are applied in the package README before the join.

> # DC-REQ-01 | Focused confirmation — ACCEPT
>
> Accepted candidate: 645ec1fa80982db8d98c6b38e901f3784072ba96.
> Inspected main: d332844823a96e523e76d755a2adc92ea528e52a.
>
> H01–H03 are resolved. M01–M03 are substantially resolved. The candidate is accepted for documentation scope, subject to the following minor closure corrections. No further review iteration is required.
>
> 1. Reconcile the authorization invariant with the required behavior:
>    - Public access grants current-head reading and eligible authenticated adoption/copy, not source mutation.
>    - Retired-owner inspection does not prohibit authorized restoration or the separately specified receipt-replay behavior.
> 2. Correct the database recovery invariant:
>    - Replace the reference to the retired database-operations.md contract with the current database-infrastructure.md obligations and STOR-Q4.
>    - Require exact reconstruction of collection state and content at the selected recovery point, including valid content chains. Do not imply an unconditional zero-data-loss recovery guarantee.
>    - Keep STOR-Q4 NOT RUN.
> 3. Keep the existing implementation gaps and mechanism census. Do not resolve them by changing requirements.
>
> Persist this focused ACCEPT in REVIEW.md. Reconcile current main, archive the Change, update the applicable indices and ledger, and perform the ordinary standalone squash join under the repository join lock.
>
> Run proportionate documentation checks and the mandatory structure gate. Record the landed SHA and retire the clean owned worktree following the repository lifecycle.
>
> No executable changes. No provider calls, migrations or expanded qualification.
>
> Return a compact closure receipt. Do not begin simplification construction yet.
