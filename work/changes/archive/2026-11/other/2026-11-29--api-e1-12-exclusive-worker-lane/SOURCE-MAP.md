# API-E1-12 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

tools/dev-environments/src/application/dev-agent-client.mjs::validateClientArgs,verifyIdentity,buildAgentExecArgs,withOwnedAgentExec,runAgentCommand; dev-agent-proof-session.mjs::runSession,runBurstSession,runMalformedSession,runHistorySession (current shared proof mode); apps/agent-worker/src/client/proof.ts::runProofSession first-frame branch, main argv guard. Current mode proof trusts first frame to choose mutation/history, so host-only fence insufficient. DER01/02 actual process/identity checks retained.

**Write collision:** DER01/02 exec; DER03 qualification consumers; 16 same CLI owner but distinct role. Preserve previous proof protocol and oracle.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
