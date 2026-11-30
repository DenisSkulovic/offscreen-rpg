# API-E1-02 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

packages/platform/temporal-runtime/src/host.ts opens native Worker and Client; src/index.ts exports existing host; package.json currently only root. `Connection.lazy` and `ensureConnected` from inspected 1.24.0 pin; static connect does not close on rejection. `apps/agent-worker/src/admission.ts::verifyNamespace` expects namespaceInfo.name/id/state 1 or NAMESPACE_STATE_REGISTERED. Do not import Worker diagnostics into platform. `apps/agent-worker/src/client/main.ts::connectNative` remains CLI-specific; its policy must not change.

**Write collision:** Worker admission source also touched by 03 only if importing Refusal; 03 after 02. Separate temporal-runtime manifest edits from 01 lockfile transaction.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
