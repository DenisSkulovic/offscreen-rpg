# D04-E1-02 | ordered task cards

READY (dependency-gated), commissioned; predecessor D04-E1-01. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement public receipts and monotonic comparison | PROPOSED

- Requires: D04-E1-01. Verified worktree and explicit commission.
- May write: `packages/story-interface/src/narrative-campaign/receipts.ts`, `packages/story-interface/src/narrative-campaign/index.ts`, `packages/domain/campaign-authority/test/commands.test.mjs`, `packages/domain/campaign-authority/test/receipts.test.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `packages/domain/campaign-authority/PLAYER-SEAM.md §2`; `packages/domain/campaign-authority/PHYSICAL.md §§2–3`; group PROOF §1 and frozen request-codec/player-seam specimens for independent expected vectors.
- Algorithm: Implement exact strict state/reason/result unions and portable projection/compareReceipt, int31 and <=1024 compact bytes; unknown attempt separate from durable receipt. Validate owner-scoped key and expected result, not private IDs. Construct commands and receipts tests using actual compiled named ESM imports from the D04 package context, independent literal canonical expectations, full escaped/CJK/NUL input and strict request/receipt shape; no copied implementation-as-oracle.
- Test/source gate: Source gate only for T01; exact test/file/export and semantics review. T02 runs the complete early portable suite.
- Negative: Crossed key/kind/campaign/result, terminal mutation, version reversal, extra private fields.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/P03/P05 obligations and stop reason.

## T02 | Implement scene, offer and bounded read codecs | PROPOSED

- Requires: D04-E1-01; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/story-interface/src/narrative-campaign/scene.ts`, `packages/story-interface/src/narrative-campaign/index.ts`, `packages/domain/campaign-authority/test/scene.test.mjs`, `packages/domain/campaign-authority/test/isolation.test.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `packages/domain/campaign-authority/PHYSICAL.md §5`; `packages/domain/campaign-authority/PLAYER-SEAM.md §3`; `packages/storyteller/src/narrative-v1/contracts.ts`; group PROOF §1 (exact portable test/graph/Vite program), frozen player-seam specimen, actual story-interface/web manifests and graph checker/negative fixture.
- Algorithm: Implement candidate/offer parsers and all read DTOs; fixed choice shapes, exact duplicate predicate, scalar/byte cap and title NFC, server-issued UUIDs only on published offer, historical canChoose=false. Strict metadata, pagination and cursor checks. Extend the existing narrative-campaign explicit barrel with exactly the selected portable names; no second package export or server/persistence import. Build scene.test.mjs with actual compiled named imports and independent scene/current/history/collection/offer vectors; build isolation.test.mjs portable export/source inventory, Node named-import and closed browser-target Vite probe, SQL-free graph positive/negative checks from group PROOF §1. Do not require absent server/fixture/registry source or edit app configuration.
- Test/source gate: From root: `pnpm exec turbo run build --filter=@offscreen/campaign-authority...`; `pnpm --filter @offscreen/campaign-authority exec node --test test/commands.test.mjs test/receipts.test.mjs test/scene.test.mjs test/isolation.test.mjs`; `node scripts/repo-tools/module-graph.mjs --json`; `node --test scripts/repo-tools/module-graph.test.mjs`. Apply group PROOF §1 portable predicates, including Vite subprocess and introduced-edge comparison to 01 baseline. Repeat affected portable checks on actual joined target and record exact SHA/artifact identities; no native or full component proof claim.
- Negative: Duplicate localKey/label/intent, unsupported result, history executable flag, oversized body or leaked internal intent refused.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/P03/P05 obligations and stop reason.
