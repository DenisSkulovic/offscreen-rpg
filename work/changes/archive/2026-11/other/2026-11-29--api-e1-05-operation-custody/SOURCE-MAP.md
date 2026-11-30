# API-E1-05 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

New `apps/api/src/foundation/http/operation-gate.ts`, `apps/api/src/foundation/http/rpc-scope.ts`, `apps/api/src/foundation/health/state.ts`. Existing Worker execution.ts scoped/Window returns after grace even if native remains unsettled; not safe as HTTP permit owner. RUNTIME R2 selects 2 submit + 6 read, 12s monotonic, 5s RPC, 1s settlement, readiness single 5s/10s, no queue. Installed SDK withAbortSignal replaces previous context, withDeadline shares async local storage.

H03: `rpc-scope.ts` owns the single effective RPC budget; the pinned connection receives an absolute wall-clock deadline, not the whole remaining operation window. 05 T03 supplies exact clock/call-count assertions; 08 T01/T02 execute them and native scope discrimination.

**Write collision:** None beyond normal shared Git/catalog join.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
