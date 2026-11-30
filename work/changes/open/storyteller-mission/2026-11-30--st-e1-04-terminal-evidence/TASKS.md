# ST-E1-04 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. Proposed; M01 pre-freeze census reconciled; independent readiness pending, no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: ST-E1-01, ST-E1-03. [Group](../README.md) · [Construction](../CONSTRUCTION.md) · [Proof](../PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Validate exact delivery header and candidate shape | Proposed (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/03: exact schemas, original preparation/registry helper and shared test fixture joined.

May write: `packages/storyteller/src/narrative-v1/terminal.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §4 (terminal paragraph); [../CONSTRUCTION.md](../CONSTRUCTION.md) §1.2; [packages/storyteller/NARRATIVE-MISSIONS.md](../../../../../packages/storyteller/NARRATIVE-MISSIONS.md) §5; `packages/storyteller/src/narrative-v1/contracts.ts`.

Algorithm: Implement header comparison of both delivery IDs and prepareDigest plus exact commitment equality before candidate deep parse; non-success strict header -> non-success only with valid IDs. Strict candidate scene/choice/evidence/selection shape and explicit lists, scalar/byte bounds, normalized duplicate labels/intents, no unsupported fields. Preserve original text and optional description. No semantic prose oracle.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 actual negatives missing ID non-success, malformed candidate/extra fields/overflow, mismatched commitment.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Bind observations and resolve exact presented evidence | Proposed (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/03: exact schemas, original preparation/registry helper and shared test fixture joined.

May write: `packages/storyteller/src/narrative-v1/observations.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §4 (observations paragraph); `packages/storyteller/src/narrative-v1/projections.ts`; `packages/storyteller/src/narrative-v1/prepare.ts`; [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §4.

Algorithm: Capture bounded observation envelope and exact aggregate tuple; validate scope/view/grants and preparation/delivery. Rebuild registry including omitted initial records, add late sources in consecutive alias order, exact selected library.read descriptor, new consultation UUID; refuse contradictory bytes/metadata and wrong range/role even unused. Resolve only presented aliases to exact E with permitted relations, preserve order. Keep stage for 05; no receipt authentication, read or storage.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 prove crossed delivery with same prep distinct s2 histories, reused skipped/late ID, unselected descriptor, guessed evidence.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author terminal and evidence discriminator tests | Proposed (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/03: exact schemas, original preparation/registry helper and shared test fixture joined.

May write: `packages/storyteller/test/narrative-v1-terminal.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §§1.2,4; [../PROOF.md](../PROOF.md) A5/A6/A8; `packages/storyteller/src/narrative-v1/terminal.ts`; `packages/storyteller/src/narrative-v1/observations.ts`; `packages/storyteller/test/narrative-v1-fixtures.ts`.

Algorithm: Test actual internal terminal/observation functions with prepared fixture, strict whole candidate and exact refusal codes. Both correctly bound same-prep histories with same candidate alias but distinct late source map, crossed pairs refused in both directions. Test malformed/missing deliveryId on non-success; valid non-success refuses without interpreting. Include skipped consultation ID reuse, exact source metadata collision, late alias sequence, all relation categories, exact ranges and serialized bounds, no invented source.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 runs. Assert positive expected E tuples independently, no self-comparison-only proof.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
