# Usage | USG-D01 E2 simplified revision and maintenance blocker

2026-12-10. Resumes the 2026-12-09 commission (ChatGPT planner) to replace the E2 online staged-generation build with two projection relations and protected single-transaction reconstruction under the finance lock. The work was interrupted at a usage limit with an uncommitted 20k-validated discriminator. Branch `design/usg-d01-e2-simplified`, fast-forwarded to main `dfad7142a` before the commit. The worktree, the discriminator and its 20k result were kept, not repeated.

**Owner direction (relayed by ChatGPT):** six mechanism decisions, recorded in [OWNER-ACCEPTANCE](../../../designs/open/usage/OWNER-ACCEPTANCE.md#e2-simplified-revision-decisions-2026-12-10):

- First-time allowance initialization is an additive publication with account-scope reconstruction; ordinary allowance changes stay immediate.
- `readLifetimeUsage`'s raw fallback stays read-only and only applies when no rule exists.
- Stored semantics in `usage_rule_total` are derived metadata; settlement and closure need no current policy.
- The lane statement is corrected (multiple lanes of one transport are schema-legal and administration refuses them; attribution stays transport-pooled).
- The 20/100 rule bounds are kept.
- USG-SIMP-01's exact incident predicates are reused.

The 20k run is preliminary only. The instruction was to run the 1M discriminator once and, if it failed, to block the mechanism without tuning, redesigning or raising the timeout.

**Evidence (actually run).** Docker Desktop was stopped, and the user authorized starting it. Discriminator 09 ran once on a disposable PostgreSQL 18.7 container (2 CPU, 2 GiB, no network), and the container was removed afterwards. [Receipt](../../../designs/open/usage/specimens/e2/receipts/2026-12-10-pg18-maintenance-1m.json): 27 checks, 15 PASS, 12 FAIL.

- Account scope committed within 5 s: 1,116.6 ms for one rule and 1,459.8 ms for 19 rules at a 100k-operation account, 84.6 ms for 20 rules at a 90-operation account, and 1,484.5 ms for a 20-rule repair. Audits found zero mismatches, and all five corrupted reconstructions were refused without writing.
- Platform scope: reconstructing the 2 mandatory rules over 1M operations was terminated by `transaction_timeout`. Reconstruction took 3,942.6 ms and the oracle did not finish; client wall time was 5.154 s and nothing was written.
- Every later platform case and the induced lock-hold and settlement scenario then refused at the expected-revision check. Those cases are incomplete, NOT RUN at 1M in substance; one PASS is vacuous.

**Outcome.** The selected single-transaction maintenance mechanism is BLOCKED for platform scope. The candidate was rewritten in place with a binding-E1 versus proposed-E2 table, the decisions applied and the blocker marked; README standing and requirements were reconciled. Proposed, not defended or ratified.

**Next.** The owner decides how to resolve the platform-scope blocker. Per instruction, no alternative was designed, the timeout was not raised and the online lifecycle was not restored. Owner decisions on M01 and M02 are also still open. No construction, migrations, grants, paid calls or additional agents.
