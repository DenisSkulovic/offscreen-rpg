# ST-E1-01 | task queue

Base `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. READY per [independent readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md) at `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; not commissioned; M01 reconciled; H01–H03 closed; no dispatch. Selected task: none. Serial T01 → T02 → T03. Predecessors: none. [Group](../../../../../designs/archive/storyteller-mission/implementation-record/README.md) · [Construction](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) · [Proof](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md). Shared worktree: parent serializes cards, no child Git writes or tests on other worktrees.

## T01 | Define exact local DTOs and scalar/tuple parsers | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. None; ratified canonical contract and pre-freeze census required.

May write: `packages/storyteller/src/narrative-v1/contracts.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.1,1.2.1 (parser table); [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §2; `packages/domain/library/SCHEMA.md` §4; [packages/storyteller/NARRATIVE-MISSIONS.md](../../../../../../packages/storyteller/NARRATIVE-MISSIONS.md) §5.

Algorithm: Implement exact public/internal readonly tuples, NarrativeFault, Plain and named detached phase parsers in §1.2.1. Shape-only strict schemas with explicit typed bounds and mapped phase faults; no whole PrepareInput/TerminalDelivery/TerminalObservations parser. Preserve exact identities/grant epoch, purpose missing-material marker vs malformed shape, P-specific cap and lookup syntax. No raw caller objects or legacy/domain imports. Schema issue order never chooses public codes.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Exact DTOs compile in final assembly; malformed Unicode/unsafe integer, wrong tuple length and unsupported role cannot pass. T03 and 06 own proof.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T02 | Implement safe bounded data snapshot and tuple encoding | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T01 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. None; ratified canonical contract and pre-freeze census required.

May write: `packages/storyteller/src/narrative-v1/capture.ts`, `packages/storyteller/src/narrative-v1/commitments.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.1,1.3; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/tsconfig.json`; `packages/config/typescript/base.json`.

Algorithm: Implement readRecordShell, recordFramingBytes, snapshotPlain and captureField exactly in §1.2.1, shared raw budget and original depth; explicit shape/limit codes. Proxy-before-reflection, descriptor-only shallow deferred shell, strict dense arrays/records, no getter/trap/toJSON invocation. Implement fixed tuple compact JSON SHA-256 codec and byte/scalar/equality helpers. No whole raw envelope parse, generic service or public helpers.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: No caller side effects or alias sharing; malformed scalar, -0, nonfinite, cycle, proxy/accessor and oversize inputs refuse. T03/06 own proof.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.

## T03 | Author local contract/codec discriminators | PLANNER-READY (not commissioned)

DEPTH=PATCH

Requires: T02 source receipt and exact previous postcondition; Pre-freeze M01 census complete, independent readiness verdict and explicit commission; actual target and predecessor postconditions verified. None; ratified canonical contract and pre-freeze census required.

May write: `packages/storyteller/test/narrative-v1-contracts.test.ts`.

Must not write: anything else, shared catalogs, other Changes, legacy source/tests, lockfile, app activation or runtime configuration.

Read: [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §1.1–1.3; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/capture.ts`; `packages/storyteller/src/narrative-v1/commitments.ts`.

Algorithm: Use node:test/assert, exact independent compact JSON literal and SHA vectors; assert shape, identity and count lower/upper/one-over, separate domain tags, Unicode astral vs combining, malformed scalar. Use counters for getters/proxies/toJSON to prove no invocation; include sparse arrays, custom prototypes, cycles, symbols and unknown keys. Test readRecordShell rejects an own accessor without invoking it and leaves a nested hostile value deferred; captureField then rejects it with the supplied shape code. Test shared budget framing/remaining across two fields, local cap versus aggregate limit code (including tie), original depth and detached snapshot bytes. Assert exact controlled fault codes and no shared state. No generic hostile-JS framework.

Test / source gate: Source-only gate; parent inspects permitted diff and exact task postcondition. Behavioral tests assigned to ST-E1-06; no build/typecheck/test command now.

Negative / downstream discriminator: Source gate; actual test in 06. Negative cases assert exact named refusal or internal controlled fault, not generic throw. No specimen import.

Stop: missing named prerequisite, changed material contract, unsafe ownership/permission, unexpected dependency or failed assigned proof; return exact file/symbol, assumption and smallest reproducer to planner. No independent redesign, fallback, broad test suite or successor dispatch.

Receipt: source SHA, changed paths, exact postcondition, assigned command/exit or source-only NOT RUN, actual failure if any. Parent alone owns staging, commit, lifecycle and join.
