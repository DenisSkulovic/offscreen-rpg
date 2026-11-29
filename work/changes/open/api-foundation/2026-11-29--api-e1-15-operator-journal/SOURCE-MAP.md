# API-E1-15 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

tools/dev-environments/src/application/dev-agent-proof-session.mjs::openRunJournal,readRunJournal,appendJournal; dev-agent-client.mjs::runAgentCommand legacy non-fsynced receipts. API journal is separate role-specific evidence, not product persistence. New `tools/dev-environments/src/application/dev-api-foundation-journal.mjs`. Existing slot lock acquired by 16, never recursively acquired here.

**Write collision:** New journal module only; no shared proof journal rewrite. Preserve Worker proof file and receipt format.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
