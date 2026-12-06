# DUR-D01 | E2 consolidated candidate — Durable Writer and Funded Execution

**Standing:** central convergence 2026-12-06, basis `main` `d55b89ac9`. Supersedes open alternatives in [E1](E1-DRAFT.md), [round 1](E1-CONVERGENCE.md) and [round 2](E1-EVIDENCE.md); the README owner decisions of 2026-12-05 are applied, not re-asked. Not ratified, commissioned, activated; no paid calls. Shared contracts: [central convergence](../../committee/first-playable/CONVERGENCE.md) §6 (execution and finance), §2 (lifecycle), §7 (evidence).


> **R1 corrections (2026-12-06, after independent review):** **Not ratifiable as written.** The "history carries ids/digests only; no codec" selection is withdrawn (C1). Transfer, continue-as-new, reset, the Worker Versioning comparison and Usage-owned Run binding are restored (C2). The Usage composition boundary is C3. Custody windows and the lease epoch are C4. The content boundary is open under DUR-INV-1 (§16.5). OD-W6-7 is withdrawn. See [CONVERGENCE §16](../../committee/first-playable/CONVERGENCE.md#16-r1--response-to-the-independent-review-2026-12-06); §16 controls where it differs below.
## Selected
- Native Temporal Workflow per attempt and Activities in `packages/domain/story-play/src/{workflows,activities}`; generic `apps/worker` host; Temporal 1.24.0 moved to catalog.
- Usage tx-scoped cores (`lockFinance`, `openOperationInTransaction`, `reserveAttemptInTransaction`, `observeAttemptInTransaction`, `inspectOperationInTransaction`, `checkCombinedAffordabilityInTransaction`); existing wrappers kept.
- Launch/decision/Start/retry T0 finance-first; HMAC quote token bound to the command key; financial task = attempt.
- Deterministic workflow id per attempt; post-commit start + 60 s Schedule reconciler; SQL slot is the dedupe.
- Run binding from Activity Info in Story Play attempt; composition digest verified at bind (M05/M06).
- Paid-result custody: normalized step result committed with Usage settlement before Activity completion; `recover-step` never resends.
- Publication clearance read under finance lock (CAM-Q6); H-DUR-05 mapping; explicit retry only after `failed_known`.
- History carries ids/digests only; `patched()` versioning; continue-as-new unnecessary; reset/transfer gated.
- Sponsored supplier-expense product path on user accounts; separate internal diagnostic account; scripted transport in `synthetic_only` lanes.

## Pending owner decisions
OD-W6-6 (POC product-path funding), OD-W6-7 (no codec while history is ids-only).

## Physical footprint (proposed, step 5)
```text
packages/domain/story-play/src/{workflows,activities,admission,execution}/**   NEW
packages/domain/story-play/src/worker.ts                                        NEW export for the host
packages/commerce/usage/src/{operations,dispatch,settlement,queries,index}.ts   MOD extract tx-scoped cores
packages/ai/models/src/execution/** + package.json exports                      MOD production step adapter, scripted transport, preview sink
apps/worker/src/main.ts                                                         MOD generic host
docs/technical/platform/spending-and-entitlements.md                            MOD attempt-granular task (central)
```
