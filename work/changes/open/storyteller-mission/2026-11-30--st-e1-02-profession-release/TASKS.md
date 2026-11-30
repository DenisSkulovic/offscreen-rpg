# ST-E1-02 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. Proposed; M01 pre-freeze census reconciled; independent readiness pending, no dispatch. Selected task: none. Serial T01 → T02. Predecessors: ST-E1-01. [Group](../README.md) · [Construction](../CONSTRUCTION.md) · [Proof](../PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Compile exact reviewed profession assets | Proposed (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01: strict ReleasePin/Asset DTOs and scalar/codec helpers joined.

May write: `packages/storyteller/src/narrative-v1/content.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §2; [packages/storyteller/NARRATIVE-CONTENT.md](../../../../../packages/storyteller/NARRATIVE-CONTENT.md) §§2–4; [packages/storyteller/NARRATIVE-MISSIONS.md](../../../../../packages/storyteller/NARRATIVE-MISSIONS.md) §1; `packages/storyteller/src/narrative-v1/commitments.ts`.

Algorithm: Create six exact static TS strings in reviewed order, raw UTF-8 SHA per asset, fixed manifest tuple/pin. Validate initial expected digest, no CR/BOM/invalid scalar; exact pin resolution and typed refusal, no latest. `instructionRows` selects fixed purpose plus constitution and three craft skills. Return detached content. No asset file loader, profile lookup or generic registry.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; exact released manifest digest and no unreviewed content or dependency. T02/06 own actual tests.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Author immutable release proof | Proposed (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. 01: strict ReleasePin/Asset DTOs and scalar/codec helpers joined.

May write: `packages/storyteller/test/narrative-v1-content.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §2; [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §3; `packages/storyteller/src/narrative-v1/content.ts`; `packages/storyteller/test/storyteller.test.ts`.

Algorithm: Construct expected six IDs/revisions and independent expected raw asset digests from reviewed text; pin manifest golden; check opening vs continuation guidance order, unknown and mismatching release pin, detached copies and mutation of returned data cannot alter subsequent lookup. Test wrong family/digest and invalid content identities, no fallback.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; 06 runs. No filesystem, provider or copied legacy profile code.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
