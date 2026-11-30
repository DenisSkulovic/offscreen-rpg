# NEXT-E1-28 | Final browser oracle corrections

**State:** Done (source) 2026-11-30 on `implementation/nextjs-foundation`; api-integration compile PASS; web-transport and resolution-intent-store unit tests PASS; native NOT RUN. **Base:** `da75d356a681fea42f5167ba2d2dd47cd736bc59`. Worktree branch `change/next-e1-28-final-browser-oracle-corrections`. [Group](../../../../../designs/archive/nextjs-foundation/implementation-record/README.md). Owner assignment 2026-11-30. One file of test source; no child agents; no production change.

## Native receipt preserved (owner-operated, against `da75d356a`)

24 nodes, 19 passed, 5 failed including parent groups; 107233.978287 ms; Q1 passed; owned PostgreSQL fixture removed. C3 now passes. Only two leaves fail:

- C2: `response.text()` differed from the captured body. The native output shows a charset-decoding discrepancy for an em dash, so the comparison was a redundant, defective oracle.
- D3: the held stale 202 was transport-cancelled (`net::ERR_ABORTED`) after owner suspension, which the oracle rejected.

## Scope: `tools/api-integration/test/web-e1-qualification.integration.ts` only

1. **C2.** The browser-text equality assertion is removed (and raw RSC payloads are never dumped into failures). Preserved: upstream GET/200, positive B canary, absent A canary, fulfillment of the exact captured response, `response.finished()` null, no request failure, retained-document observer and eventual authorized B document.
2. **D3.** Accepts either (a) delivery: `requestfinished`, no transport failure, no fulfill error; or (b) protective cancellation observed specifically as `net::ERR_ABORTED`, as permitted by QUALIFICATION-FIXTURES.md section D and implemented by the `fence.onSuspend` abort registration in `web-transport.ts`. Any other failure or a timeout fails. Which one occurred is recorded as a test diagnostic. Preserved: genuine upstream 202, stable original document, held observation, newer pointer seeding, byte-for-byte pointer checks before and after navigation, `finally` cleanup. Added API-side custody at the end: the genuine admitted operation receipt for the original operation ID and exactly one persisted `story_resolution` row (no blind resend).

Complementary proof: the focused late-completion and pointer-custody unit tests. Not changed: every other specimen; no additional scenarios, no production change. No Docker, database, dependency installation, native execution, cluster operation or `main` merge.
