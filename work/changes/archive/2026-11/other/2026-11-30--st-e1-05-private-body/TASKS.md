# ST-E1-05 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. READY (dependency-gated) per [independent readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md) at `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; not commissioned; M01 reconciled; H01–H03 closed; no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: ST-E1-03, ST-E1-04. [Group](../../../../../designs/archive/storyteller-mission/implementation-record/README.md) · [Construction](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) · [Proof](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Validate exact active artifact selection and provenance | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 03/04: prepared context, terminal binding and evidence resolution functions plus fixtures joined.

May write: `packages/storyteller/src/narrative-v1/selection.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 I5–I6,5 selection paragraph; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §4; `packages/domain/library/CONTRACT.md` §2; `packages/domain/library/SCHEMA.md` §§3–4; `packages/storyteller/src/narrative-v1/observations.ts`.

Algorithm: Implement resolveSelection over I5 detached parsed observations and ordered evidence only. Exact active rows, nested stageId, open/no-pending even empty, fence/capabilities, A version/alias/path/role/provenance. Selection semantics selection-mismatch; caps limit-exceeded. No eager stage parse before evidence or actual D02 authority. ASCII artifact UUID sort.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 prove stale, missing provenance, zero fence, duplicate, scratch, foreign stage and crossed artifact deliveries.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Assemble pure terminal interpretation and body codec | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 03/04: prepared context, terminal binding and evidence resolution functions plus fixtures joined.

May write: `packages/storyteller/src/narrative-v1/interpret.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 I0–I6,5 interpret paragraph; `packages/storyteller/src/narrative-v1/prepare.ts`; `packages/storyteller/src/narrative-v1/terminal.ts`; `packages/storyteller/src/narrative-v1/observations.ts`; `packages/storyteller/src/narrative-v1/selection.ts`.

Algorithm: Orchestrate the precise I0–I6 chain in §5 using only named phase outputs. No raw prewalk. Propagate known sanitized faults and unexpected invalid-content; reprepare and compare exact commitment before shallow association, then candidate, binding/evidence, stage/selection, body. Fresh exact body tuple incl. deliveryId and sceneTuple, 64 KiB cap and detached result. No seal/result ID, grant, effects, fallback or logging.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; T03/06 actual complete body vectors and no-success on refusal.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author complete opening/continuation and artifact proof | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 03/04: prepared context, terminal binding and evidence resolution functions plus fixtures joined.

May write: `packages/storyteller/test/narrative-v1-interpret.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 I0–I6,5; [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §3 (05 T03), A5–A8; `packages/storyteller/src/narrative-v1/interpret.ts`; `packages/storyteller/test/narrative-v1-fixtures.ts`; `packages/storyteller/src/narrative-v1/prepare.ts`.

Algorithm: Use actual relative prepareNarrative/interpretNarrative wrappers. Retain all original positive/negative artifact cases, independent body goldens, exact same-prep correct and both crossed source/artifact pairs, deterministic replay and detachment. Add public I0–I6 single/mixed-invalid, hostile deferred subtree and raw-cap tests in group PROOF §3 (05 T03): assert exact sanitized refusal and zero deep-access counters, no candidate/body on every refusal. Use shared fixture; no simulated runtime.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 runs. No target-provider call.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
