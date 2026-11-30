# ST-E1-02 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. READY (dependency-gated) per [independent readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md) at `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; not commissioned; M01 reconciled; H01–H03 closed; no dispatch. Selected task: none. Serial T01 → T02. Predecessors: ST-E1-01. [Group](../../../../../designs/archive/storyteller-mission/implementation-record/README.md) · [Construction](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) · [Proof](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Compile exact reviewed profession assets | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01: strict ReleasePin/Asset DTOs and scalar/codec helpers joined.

May write: `packages/storyteller/src/narrative-v1/content.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.1–1.2.2 L1,2; [packages/storyteller/NARRATIVE-CONTENT.md](../../../../../../packages/storyteller/NARRATIVE-CONTENT.md) §§2–4; [packages/storyteller/NARRATIVE-MISSIONS.md](../../../../../../packages/storyteller/NARRATIVE-MISSIONS.md) §1; `packages/storyteller/src/narrative-v1/capture.ts`; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §3.

Algorithm: Create six exact static TS literals and fixed manifest; verify independent pins, scalar/CR/BOM, raw UTF-8 SHA. Implement resolveRelease and guarded getNarrativeRelease L1 (512 B raw, exact shape vs unknown well-formed pin), no raw Zod or latest. Return detached content; instructionRows fixed purpose order. No runtime file loader or registry.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; exact released manifest digest and no unreviewed content or dependency. T02/06 own actual tests.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Author immutable release proof | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01: strict ReleasePin/Asset DTOs and scalar/codec helpers joined.

May write: `packages/storyteller/test/narrative-v1-content.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 L1,2; [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §3 (02 T02); `packages/storyteller/src/narrative-v1/content.ts`; `packages/storyteller/test/storyteller.test.ts`.

Algorithm: Use actual relative compiled getNarrativeRelease wrapper. Preserve six IDs/revisions, independent raw asset/manifest hashes, purpose guidance order, exact release and detached-copy proof. Add exact L1 single/hostile raw negatives in group PROOF §3 (02 T02), counters zero and exact sanitized code. Unknown valid family/revision/digest differs from malformed/oversize pin. No helper-only substitute.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 runs. No filesystem, provider or copied legacy profile code.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
