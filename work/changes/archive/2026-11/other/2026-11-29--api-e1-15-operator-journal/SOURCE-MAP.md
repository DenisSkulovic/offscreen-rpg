# API-E1-15 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

tools/dev-environments/src/application/dev-agent-proof-session.mjs::openRunJournal,readRunJournal,appendJournal; dev-agent-client.mjs::runAgentCommand legacy non-fsynced receipts. API journal is separate role-specific evidence, not product persistence. New `tools/dev-environments/src/application/dev-api-foundation-journal.mjs`. Existing slot lock acquired by 16, never recursively acquired here.

H01: `parseStrictJson` exported at line 48 of dev-agent-proof-session.mjs; existing journal current-open validation is insufficient. [JOURNAL-CUSTODY](../JOURNAL-CUSTODY.md) owns new required header/record binding, checkpoint transaction, capacity and failure semantics. 10 owns registry CAS/durable writes; 15 owns actual file/checkpoint orchestration, no registry file writer.

**Write collision:** New journal module only; no shared proof journal rewrite. Preserve Worker proof file and receipt format.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
