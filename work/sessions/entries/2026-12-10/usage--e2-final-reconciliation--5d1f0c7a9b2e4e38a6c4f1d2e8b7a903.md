# Usage | USG-D01 E2 final requirements reconciliation

2026-12-10. Follows the [snapshot maintenance entry](usage--e2-snapshot-maintenance--829c594466da453cb8cb7d8ecc317fa6.md) (candidate `fbf1cbb6b`).

**ChatGPT commission.** Reconcile the canonical requirements with four owner decisions, make final focused design corrections, and publish one corrected candidate for independent defense. Do not join, construct, migrate, grant or activate.

**Owner decisions (explicitly ratified 2026-12-10, relayed by the commission).**

1. Incident isolation is operation-local by default, escalating to the payer or lane only when evidence requires it. There are no unknown thresholds.
2. Retain financial facts with no automatic expiry. Qualify 1M operations, including a 100k-operation account. Monitor growth and never deny settlement for exceeded capacity.
3. Variable-duration suspension of fresh funded work during protected maintenance is accepted. Liability recovery is preserved. Activation is exact after relevant mutations subside.
4. A first-time allowance on an account with history is refused with an explicit `allowance_preparation_required`, followed by protected zero-limit initialization. There is no asynchronous Admin workflow and no wider allowance-login permission.

These are recorded in [OWNER-ACCEPTANCE](../../../designs/open/usage/OWNER-ACCEPTANCE.md#e2-target-policy-decisions-2026-12-10). The mechanisms stay unratified proposals.

**Integration.** `origin/main` `a9e0b20a7` was merged into the design branch without conflict; no rebase and no force-push. Admin had moved to `REQUIREMENTS.md`, `src/allowance.ts` and `src/db/permissions.ts` (ADM-SIMP-01), and the dossier now cites those.

**Requirement owners changed.**

- Usage `REQUIREMENTS.md`:
  - incident isolation;
  - maintenance availability and liveness;
  - retention invariant;
  - the 100k-account qualification row;
  - first-time allowance outcomes.
  - The two resolved Needs clarification markers were replaced with "existing selected behavior, retained".
- Admin `REQUIREMENTS.md`: preparation-required refusal, and the credential-isolation exceptions for exact function grants (`not built`).
- Admin Web `REQUIREMENTS.md`: the not-saved preparation-required outcome.
- `spending-and-entitlements.md`: composer consequences and the Control allowance consequence.
- Admin product README: one operator-facing sentence.

**Design corrections in E2-CANDIDATE.**

- §5 liveness is settled as the accepted trade-off. Atomic session replacement reuses the existing abandon and start actions, and unchanged unknown exposure is included in the build.
- §5 B is replaced by the selected allowance contract. The new function `initialize_empty_sponsored_projection` is the allowance login's only projection authority.
- §5 receipt integrity:
  - `maintenance_id` and `projection_target_id` have no defaults and are never granted to the allowance login;
  - the target CHECK is NULL-safe;
  - the terminal-unique index excludes the start;
  - the functions verify the referenced start.
- §6 grants and the Admin startup checker are narrowed to exact signatures.
- §8 adds the convergence and direct SQL negative witnesses.
- §9 dispositions are updated.

**Evidence.** No specimen or native proof ran in this session. The 23/23 receipt from discriminator 10 and its limits stand. Every proof in §8 is NOT RUN.
