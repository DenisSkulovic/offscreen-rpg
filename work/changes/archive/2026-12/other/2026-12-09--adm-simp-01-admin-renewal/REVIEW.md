# ADM-SIMP-01 | independent built-result review

Repository: DenisSkulovic/offscreen-rpg
Integration target: main
Reviewed candidate: f385bb9a8d1da97ef4671aa3d0441e6c2e934b53
Main observed by reviewer: dfad7142a23dacb9f5f914971c87c2b2a6246b4c
Reviewer: ChatGPT
Date: 2026-12-10

Verdict: REVISE, narrowly scoped.

Accepted, not to be redesigned: the package organization, the dedicated requirements documents, database ownership, the financial error boundary, the intentional exports, the native database integration and the retained Web implementation.

## Findings

- **H01, grant interpreter line endings.** `db/permissions.ts` split the grant file only on LF and skipped lines starting with `--`. PostgreSQL and psql also end a line at a standalone CR, so a comment line could hide a statement the interpreter never read. Required: accept LF and CRLF; refuse a standalone CR and every other control character except horizontal whitespace and line endings before parsing; keep the grammar; keep validation before privileged psql. Tests in `permissions.test.ts`: LF and CRLF give identical rights; a comment with a standalone CR followed by an unsupported statement is refused; NUL and other forbidden control characters are refused.
- **H02, append-only audit.** `RUNTIME_PROBLEMS` did not refuse effective `REFERENCES` (including column grants) or `MAINTAIN` on `admin.access_audit`. Required: refuse both with PostgreSQL's existing privilege functions; no new query engine or abstraction; keep the existing checks and the grant file; add both negative cases to the existing ordinary-login journey table and restore each in `finally`.

## Local corrections

- Move `adminRoleExists`'s direct `db.$client.query` from `admin-setup.mjs` to the Admin permission-query owner, as native Drizzle SQL on the same executor. No new connection or abstraction.
- Add a missing-required-right witness and a PUBLIC-derived forbidden-privilege witness to the existing journey cases.
- Correct the rebase evidence narrative: Usage source changed between `1484e630a` and `dfad7142a`. The reviewer verified that the administration changes consolidate `SPONSORED_RULE_KEY` and `isPlainLifetime` with unchanged semantics, so existing native evidence may be reused on that basis together with the rebased journey.
- Correct the native refusal case counts.
- Describe the Drizzle conversion as an observed module-format incompatibility, not as a proven requirement that the whole DB package must move to ESM.

## Proof and delivery

Admin unit tests, affected setup tests, typecheck, lint, structure and the local Admin journey with the additional witnesses. Reuse unaffected evidence; no broad Usage qualification. Exact resource ownership and cleanup; no provider calls, activation, schema changes, grant expansion or dependency changes. Publish the corrected candidate; do not join until focused confirmation. No successor Change.

## Disposition

All findings and local corrections were addressed in the corrected candidate; see [CHANGE.md](CHANGE.md) for the mechanism and the focused proof.

# Focused confirmation

Reviewed candidate: 198dea3490d2d27ebd8f84a14375ab6761596db2
Main observed by reviewer: edc476c3971840be633732e9d305faef43068a82
Reviewer: ChatGPT
Date: 2026-12-10

Verdict: ACCEPTED.

H01, H02 and all local corrections are resolved. No further review cycle is required. The reviewer inspected source and evidence and did not execute tests independently.

Closure directions: reconcile current main without rewriting published history, keeping the Storyteller suppression retirements alongside Admin's four; point the README's native-permission evidence link at the archived Change and list `allowanceRoleExists` in the entry-point map; run the target structure gate at the join, reusing unaffected behavioral evidence; archive, update the ledger and record the landed SHA; squash-join, push and verify main; retire the clean owned worktree. The remaining Drizzle incompatibility stays with the Foundation DB and AuthN boundary; no module-format migration is commissioned. No successor Change.
