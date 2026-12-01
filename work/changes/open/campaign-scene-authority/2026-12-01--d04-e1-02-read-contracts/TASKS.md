# D04-E1-02 | ordered task cards

Proposed; predecessor D04-E1-01. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Implement public receipts and monotonic comparison | PROPOSED

- Requires: D04-E1-01. Verified worktree and explicit commission.
- May write: `packages/story-interface/src/narrative-campaign/receipts.ts`, `packages/story-interface/src/narrative-campaign/index.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `packages/domain/campaign-authority/PLAYER-SEAM.md §2`; `packages/domain/campaign-authority/PHYSICAL.md §3`.
- Algorithm: Implement exact strict state/reason/result unions and portable projection/compareReceipt, int31 and <=1024 compact bytes; unknown attempt separate from durable receipt. Validate owner-scoped key and expected result, not private IDs.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Crossed key/kind/campaign/result, terminal mutation, version reversal, extra private fields.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/P03/P05 obligations and stop reason.

## T02 | Implement scene, offer and bounded read codecs | PROPOSED

- Requires: D04-E1-01; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/story-interface/src/narrative-campaign/scene.ts`, `packages/story-interface/src/narrative-campaign/index.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `packages/domain/campaign-authority/PHYSICAL.md §5`; `packages/domain/campaign-authority/PLAYER-SEAM.md §3`; `packages/storyteller/src/narrative-v1/contracts.ts`.
- Algorithm: Implement candidate/offer parsers and all read DTOs; fixed choice shapes, exact duplicate predicate, scalar/byte cap and title NFC, server-issued UUIDs only on published offer, historical canChoose=false. Strict metadata, pagination and cursor checks. Extend the existing narrative-campaign explicit barrel with exactly the selected portable names; no second package export or server/persistence import.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Duplicate localKey/label/intent, unsupported result, history executable flag, oversized body or leaked internal intent refused.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/P03/P05 obligations and stop reason.
