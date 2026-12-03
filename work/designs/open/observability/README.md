# OBS-D01 | Application observability

**Standing:** revised proposal after cross-design review, 2026-12-03, inspected main `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`. Not ratified, Ready or commissioned. No source, dependency or infrastructure activation.

- [E1 design authority](E1-DRAFT.md): lean shared Pino/native OTel package, explicit safe spans, single gateway collection and exact proposed Worker metrics rule amendment. Supersedes earlier architecture; no custom span projection, event framework or direct SonicBoom.
- [SDK evidence and focused checks](SDK-INTEGRATION.md): prior isolated experiment, owner-operated 3/3 PASS after native stdout correction; not simplified-target proof. Superseded unpublished specimen retained locally, not active code.
- Consumer input: [API](FROM-API-D01-CHATGPT.md), [Web](FROM-WEB-D01-CHATGPT.md), [Worker](FROM-WRK-D01-CHATGPT.md). Historical offers remain input, not override of current proposal.
- Revised counterpart offers: [API](../api-app-foundation/FROM-OBS-D01-CHATGPT.md), [Web](../web-app-foundation/FROM-OBS-D01-CHATGPT.md), [Worker](../worker-pod/FROM-OBS-D01-CHATGPT.md), [Temporal](../temporal-runtime/FROM-OBS-D01-CHATGPT.md), [AuthN](../authn/FROM-OBS-D01-CHATGPT.md). Affected integration proposals reconciled, still held.

Next gate: coordinator/independent review of the revised design, owner ratification including exact Worker rule amendment and explicit Web trace/flush limitation, then scoped construction planning and separate infra enrollment authority. Host-only work remains independent. No new runtime workspace until accepted.
