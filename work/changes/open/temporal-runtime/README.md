# TMP-D01 | Proposed Temporal runtime construction

**Standing:** Proposed planning at owner request; no Change Ready or commissioned. Inspected `main` `3cd49f2709648de54cf5f08e2f424d910be7080b`. [Design](../../../designs/open/temporal-runtime/README.md), [Worker batch](../worker-pod/README.md). Reconcile both and OBS/AGT before launch. The selected E1 is evolutionary integration, not replacement of durable execution authority. No source or native proof newly run here.

| Change | Outcome | Predecessor / release gate | Status |
| --- | --- | --- | --- |
| [TMP-01](tmp-01-one-shot-worker/CHANGE.md) | Add minimal native one-shot API | Accepted specimen, exact installed SDK, readiness | Proposed |
| [TMP-02](tmp-02-plain-verification/CHANGE.md) | Plain qualification owns independent Client and fresh Workers | TMP-01 accepted on main; borrower/late-ack settlement contract | Planner-blocked |
| [TMP-03](tmp-03-agents-verification/CHANGE.md) | Agents qualification migrates or is superseded by accepted AGT consumer | E1 accepted on main; exact plugin contract and AGT reconciliation | Planner-blocked |
| [TMP-04](tmp-04-retire-host/CHANGE.md) | Delete legacy host and root worker exports | TMP-02 accepted; TMP-03 or accepted AGT replacement; WRK-03 accepted on main; complete tracked census | Proposed, dependency-gated |

## Integration and custody

E1 = TMP-01 only on `implementation/temporal-runtime`, from main holding reconciled accepted design and packets. E1 leaves old API intact and current production probe unchanged. After source gates and separate owner acceptance, integrate E1 into main under design lifecycle. This is a bounded additive milestone, NOT final retirement or Worker app completion. WRK branch starts from main containing that accepted E1. TMP-02/03/04 continuation uses `implementation/temporal-runtime` based on reconciled main after E1 integration/closure; reuse or recreate only as authorized by actual lifecycle. No rebase/force or cross-design cherry-pick by a child. TMP-02/03 can be joined and accepted on main independently of WRK; TMP-04 starts from main containing both accepted consumer migrations. If continuation branch is still active, coordinator first integrates actual accepted predecessor main under normal safe ancestry/ownership rules; no old snapshot overwrite. This staged integration is proposed for owner reconciliation, not automatic promotion.

TMP-02 and TMP-03 both edit the common qualification test file; serialize this ownership collision, with whichever independently released scope goes first and the other refreshing against its accepted result. TMP-02 is held on the actual guard/late-ack/cleanup borrower-settlement issue; its held status does not block E1 or WRK. TMP-04 cannot remove exports while any live consumer remains. Other designs may revise Agents entirely; the planner must reconcile rather than commission obsolete work. Do not retain duplicate APIs as final state or add a new generalized host for tests.

## Acceptance owner

ChatGPT reviews source/receipts; owner authorizes bounded integration, then separately owned native proof. Focused offline checks are on each card. Before final TMP acceptance prove native provider-free workflow/activity execution, same-run replacement, interrupted activity attempt/retry, drain and independent Client lifetime using existing suites. The existing joint runner requires its strict disposable namespace/credential/attempt admission; its full native and trace run remains NOT RUN until separately authorized. Do not bypass it. Existing probe/K8s receipts are historical only. After accepted WRK-03 and TMP-04 verify public exports, client-only closure and no remaining executable legacy use. No new proof framework.
