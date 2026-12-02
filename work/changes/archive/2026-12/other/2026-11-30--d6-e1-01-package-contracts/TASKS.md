# D6-E1-01 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status READY per pass 01; commission separate. Predecessors: none. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Create isolated workspace scaffold | READY

DEPTH=PATCH

Requires: none; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/package.json`; `packages/domain/story-execution/tsconfig.json`; `packages/domain/story-execution/src/contracts/index.ts`; `packages/domain/story-execution/src/persistence/index.ts`; `packages/domain/story-execution/src/server/index.ts`; `pnpm-lock.yaml` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: packages/domain/storyteller-developer/package.json; packages/domain/storyteller-developer/tsconfig.json; pnpm-workspace.yaml; CONSTRUCTION §1 package paragraph.

Algorithm: Create exact private ESM manifest/exports and initial typed empty persistence/server modules; preserve existing workspace glob and pins. Lockfile importer-only update, no dependency upgrade.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No root/wildcard export, no app/runtime edge.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement portable identities and fixed tuple validation | READY

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/contracts/identity.ts`; `packages/domain/story-execution/src/contracts/tuples.ts`; `packages/domain/story-execution/src/contracts/index.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §2; CONSTRUCTION §1 identity/tuple paragraph.

Algorithm: Implement named branded classes, strict named parsers for every tuple, exact ordinal/status combinations and total byte bounds. Local v4 vs native nonnil canonical UUID; native v7 positive. Reject invalid Unicode and noncanonical shape; tuple parsers only accept decoded data, Node boundary capture is T03.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Native v7 unchanged; local v7, nil, uppercase, malformed IDs, wrong order/arity and encoded overbounds refuse.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement trusted Node canonical capture and commitments | READY

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/codec.ts`; `packages/domain/story-execution/src/server/index.ts`; `packages/domain/story-execution/test/contracts.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §2; CONSTRUCTION §1 codec paragraph; packages/domain/storyteller-developer/src/client-primitives.ts::isRunId.

Algorithm: Reject proxies before reflection; dense own-data bounded arrays, no accessors/symbols/extras, detach. Implement exact encode/decode and raw byte + SHA compare. Add independent golden constants using Python stdlib json (ensure_ascii=False, compact separators) and hashlib for fixed fixture arrays including observed native v7, escaped NUL and non-ASCII. Test mutation of caller bytes/array and hostile getters.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/story-execution... && pnpm --filter @offscreen/story-execution test; require all new codec tests pass.

Negative discriminator: No traps/getters invoked; same decoded value noncanonical raw encoding, altered digest, crossed IDs, invalid UTF8 and cap refuse.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
