# ST-E1-01 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. Proposed; M01 pre-freeze census reconciled; independent readiness pending, no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: none. [Group](../README.md) · [Construction](../CONSTRUCTION.md) · [Proof](../PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Define exact local DTOs and scalar/tuple parsers | Proposed (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. None; ratified canonical contract and pre-freeze census required.

May write: `packages/storyteller/src/narrative-v1/contracts.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §1.1; [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §2; `packages/domain/library/SCHEMA.md §4`.

Algorithm: Implement exact public/internal readonly tuples and strict named schemas, scalar UUID/SHA/owner/counter checks, all purpose/policy/role/record DTO shapes in §1.1. Keep raw schema helpers private to new subpath; do not import legacy or domain implementation. No default, broad coercion, optional extra fields. Use exact caps and enum values; unknown keys reject.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Exact DTOs compile in final assembly; malformed Unicode/unsafe integer, wrong tuple length and unsupported role cannot pass. T03 and 06 own proof.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Implement safe bounded data snapshot and tuple encoding | Proposed (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. None; ratified canonical contract and pre-freeze census required.

May write: `packages/storyteller/src/narrative-v1/capture.ts`, `packages/storyteller/src/narrative-v1/commitments.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §1.2–1.3; `packages/storyteller/tsconfig.json`; `packages/config/typescript/base.json`.

Algorithm: Implement bounded synchronous own-data snapshot and typed refusal as selected. Proxy check before reflection, no getter or toJSON call. Dense arrays and strict record keys; exact scalar validation, early bounded traversal, no generic decoder service. Implement exact fixed-array compact JSON SHA-256 codec and byte/scalar/equality helpers; never hash arbitrary objects. Export only internal module helpers.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: No caller side effects or alias sharing; malformed scalar, -0, nonfinite, cycle, proxy/accessor and oversize inputs refuse. T03/06 own proof.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author local contract/codec discriminators | Proposed (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. None; ratified canonical contract and pre-freeze census required.

May write: `packages/storyteller/test/narrative-v1-contracts.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../CONSTRUCTION.md) §1.1–1.3; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/capture.ts`; `packages/storyteller/src/narrative-v1/commitments.ts`.

Algorithm: Use node:test/assert, exact independent compact JSON literal and SHA vectors; assert shape, identity and count lower/upper/one-over, separate domain tags, Unicode astral vs combining, malformed scalar. Use counters for getters/proxies/toJSON to prove no invocation; include sparse arrays, custom prototypes, cycles, symbols and unknown keys. Assert detached snapshot, no shared state. No generic hostile-JS framework.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; actual test in 06. Negative cases assert exact named refusal or internal controlled fault, not generic throw. No specimen import.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
