# W6-04 | Usage composition and sponsored funding

**State: DONE at source scope (2026-12-07).** Joined on `implementation/wave-vi-first-playable` from `change/w6-04-usage-composition`. Native G02 passed 63/63 on disposable PostgreSQL 18.7. The independent diff review returned ACCEPT WITH CORRECTIONS; the corrections are applied and the residual Mediums and Lows are recorded in [PROOF](VERIFICATION.md#receipt-2026-12-07). Migration `0008_lying_union_jack` is joined.
- [Group](../../../../open/first-playable/implementation/EPIC.md). Change branch `change/w6-04-usage-composition`, joined into `implementation/wave-vi-first-playable`.
- **Kind:** implementation.

**Outcome.** Story Play can run Usage's T0, T1, T2, transaction B, clearance and close **inside one Usage-opened transaction together with its own rows**, without gaining any power to mint a finance handle, permit or settlement outside Usage. The existing standalone operations keep their behavior. A user's sponsored allowance works with no new money concept.

**Measurable postconditions** (what W6-06 and W6-07 consume):
- **`@offscreen/usage/composition`** exports:
  - `financeTransaction(db, body)`: Usage opens the transaction, takes the finance lock (`714092631`) with `lock_timeout = 1s`, and runs the body with a `FinanceLock` handle. Only Usage can create a handle. Each handle belongs to one transaction and stops working once the body returns or throws. A failure after the body returns is reported as `commitUnknown`.
  - Transaction-scoped forms that take `(tx, fin, …)`: `openOperation`, `reserveAttempt`, `authorizeDispatch` plus `claimPermit`, `observeAttempt`, `inspectOperation`, `releaseReserved`, `closeOperation` and `bindRun`.
  - The existing permit boundary, re-exported unchanged: `consumePermit` and the `DispatchPermit` type (`dispatch.ts:70, 222`), plus the input types the caller builds (`Admission`, `Quote`, `AttemptBinding`, `Observation`, `TrustedContext`, `TrustedEvidenceSource`). The caller-side builders of those inputs belong to W6-06 (`usage-binding.ts`) and W6-07 (`steps/binding.ts`).
  - New functions: `lockActorAndPayer`, `checkCombinedAffordability` and `publicationClearance`.
- **Permit:** `claimPermit` mints the permit only after the T2 transaction that made the dispatch commit has itself committed, and that commit was acknowledged. It returns nothing after a rollback or a `commitUnknown`, and it refuses a second claim.
- **Run binding:** `usage_operation` gains a nullable, write-once Run binding, and the admission digest does not change. Binding the same Run again is idempotent. A different Run is refused. Reserve, dispatch, observe and release are refused for an unbound or different Run.
- **Import boundary:** only `@offscreen/story-play` may import the subpath, and inside it only `src/steps/settle.ts` (transaction B and the effect-id write, W6-07 T02) may import `observeAttempt`. Lint and the module graph enforce both.
- **Entitlements:** a pure `admitSponsoredFunding` predicate. The sponsored allowance is an ordinary account-scope lifetime rule named `sponsored-lifetime`, published through `publish_policy`. There is no schema change for it.

## Authority and baseline

- **Design:**
  - [DUR §5](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#5-usage-composition): composition boundary, handle, lock timeout, importers, capacity gate.
  - [DUR §6](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding): the "Binding" bullets.
  - [§7.1–7.2](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#71-generation-step): T1, T2 and transaction B, the failure windows, and `release_reserved`.
  - [§8](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#8-outcomes-clearance-publication-and-retry): clearance.
  - [§10](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#10-funding-and-the-scripted-environment): the sponsored allowance.
  - [§11](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#11-counterpart-obligations): the Usage and Entitlements rows.
  - [CONVERGENCE §2.2](../../../../open/first-playable/CONVERGENCE.md#22-launch-transaction-t0): T0 order.
- **Canon:** [spending and entitlements](../../../../../docs/technical/platform/spending-and-entitlements.md) L23, L27, L31, L39, L47.
- **Baseline:** `main` `9ec1a05f4`.
  - `packages/commerce/{usage,entitlements}` are byte-identical on `implementation/domain-wave-v` `26a3e2d2f` (see [SOURCE-MAP](SOURCE-MAP.md)).
  - Re-verify at dispatch.

## Scope

- **May change:**
  - `packages/commerce/usage/**`: `src/composition/**`, the operations, dispatch, settlement and table modules, tests and manifest exports;
  - `packages/commerce/entitlements/{src,test}/**` and its CONTRACT;
  - `eslint.config.mjs`;
  - `scripts/repo-tools/module-graph.{mjs,test.mjs}`;
  - one generated migration.
- **Retired:** the three duplicated transaction-classification helpers in `operations.ts`, `settlement.ts` and `dispatch.ts`. `financeTransaction` replaces them; the standalone operations become thin wrappers over it.
- **Excluded:**
  - Story Play composers, steps and the reconciler (W6-06, W6-07).
  - Lane concurrency and OD-W6-10. The single-flight lane is unchanged.
  - The two-stage Run transfer (DUR §9; v1 has none).
  - Admin commands, which stay unchanged.
  - Any production database, deployment, paid call or funded activation.
  - Production role provisioning for the composed transactions. Migration `0001` revokes every Usage privilege from `game_runtime` and asserts it, and canon L43 selects no real role. The native suites here run under a **disposable fixture role** (the existing pattern in `test/fixtures/postgres.ts`, canon L43 "separately authorized disposable fixture roles") granted exactly the Story Play runtime grants plus the narrow Usage custody grants. The production per-column grant census for the runtime role is chosen by the Usage owner with a security review and is a **HELD funded-activation gate** ([group README](../../../../open/first-playable/implementation/EPIC.md#funded-activation-outside-construction)).

## Collisions and order

- **Early start:** the source tasks T01–T06 may start from `main` before Wave V merges, because none of their packages change in Wave V.
- **T07 (migration generation and the native suite)** runs only on `implementation/wave-vi-first-playable`, after Wave V has merged to main and that branch has been created from it. The migration stream (Wave V README, "Shared exclusive writers") lands WVW-10, WVW-07 and WVW-08 first. Generate last, after merging the integration head, and regenerate if another migration joined. Never renumber by hand.
- **Shared exclusive writers:** `eslint.config.mjs` and `module-graph.mjs` (also W6-07, for the Story Play package rule); `pnpm-lock.yaml` and manifests (custodian).

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T07.
- **Proof:** [PROOF](VERIFICATION.md).
- **Size exception:** seven tasks, about 25–40 minutes of active implementation. The handle, Run binding and permit claim form one financial trust boundary, and splitting them would let the composition land without its guards.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged | — |
| Technical | changed at closure: the [spending and entitlements](../../../../../docs/technical/platform/spending-and-entitlements.md) L23 note "selected … not implemented" becomes implemented at source scope; Usage `README.md` and Entitlements `CONTRACT.md` gain the composition and sponsored rows | PROOF G01–G02 |
| Code | changed: see SOURCE-MAP; negative: a forged, leaked or retained handle, a foreign Run, a second permit claim and a `commitUnknown` claim all refuse | PROOF |

Reconciliation ledger: completed at closure. Planned rows: the canon L23 status, the Usage README and the Entitlements CONTRACT.
