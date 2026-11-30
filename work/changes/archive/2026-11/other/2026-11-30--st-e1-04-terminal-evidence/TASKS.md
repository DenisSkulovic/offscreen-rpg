# ST-E1-04 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. READY (dependency-gated) per [independent readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md) at `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; not commissioned; M01 reconciled; H01–H03 closed; no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: ST-E1-01, ST-E1-03. [Group](../../../../../designs/archive/storyteller-mission/implementation-record/README.md) · [Construction](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) · [Proof](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Validate exact delivery header and candidate shape | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/03: exact schemas, original preparation/registry helper and shared test fixture joined.

May write: `packages/storyteller/src/narrative-v1/terminal.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.1–1.2.2 I1–I2,4 terminal paragraph; [packages/storyteller/NARRATIVE-MISSIONS.md](../../../../../../packages/storyteller/NARRATIVE-MISSIONS.md) §5; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/capture.ts`.

Algorithm: Implement BoundDelivery, validateDeliveryBinding and parseWriterCandidate signatures exactly §4. I1 safe commitment and shallow envelope/header-only binding (1 KiB scalar header each); completed requires candidate key, non-success forbids it and returns without deep reads. I2 snapshot only candidate and strict detached parse with exact duplicate/bound faults. Never deep-walk observation/candidate before binding.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 actual negatives missing ID non-success, malformed candidate/extra fields/overflow, mismatched commitment.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Bind observations and resolve exact presented evidence | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/03: exact schemas, original preparation/registry helper and shared test fixture joined.

May write: `packages/storyteller/src/narrative-v1/observations.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 I3–I5,4 observations paragraph; `packages/storyteller/src/narrative-v1/projections.ts`; `packages/storyteller/src/narrative-v1/prepare.ts`; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §4; `packages/storyteller/src/narrative-v1/terminal.ts`.

Algorithm: Implement bindObservations(context,bound,candidate) and resolveEvidence. Charge one raw 128 KiB observation budget incl. checked header; bind scope/view/grants/stageId, capture late rows, verify combined registry, map E before stage/alias capture. Then capture/parse stage and artifact aliases, measure full exact 64 KiB framing; return detached BoundObservations with ordered evidence. Never eager whole-observation safeParse. No live authority.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 prove crossed delivery with same prep distinct s2 histories, reused skipped/late ID, unselected descriptor, guessed evidence.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author terminal and evidence discriminator tests | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01/03: exact schemas, original preparation/registry helper and shared test fixture joined.

May write: `packages/storyteller/test/narrative-v1-terminal.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 I1–I5,4; [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §3 (04 T03), A5/A6/A8; `packages/storyteller/src/narrative-v1/terminal.ts`; `packages/storyteller/src/narrative-v1/observations.ts`; `packages/storyteller/test/narrative-v1-fixtures.ts`.

Algorithm: Retain all existing terminal/evidence cases, correct and crossed same-prep source mappings, non-success, registry/relation/range/alias/serialized bounds. Add mixed-invalid I1–I5 discriminators in group PROOF §3 (04 T03), exact fault and no deep access. Use actual internal phase functions with their exact typed outputs; public interpretation proof owned by 05 T03. No helper test as substitute for public route.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 runs. Assert positive expected E tuples independently, no self-comparison-only proof.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
