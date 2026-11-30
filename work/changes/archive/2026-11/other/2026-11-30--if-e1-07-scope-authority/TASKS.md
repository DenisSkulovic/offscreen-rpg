# IF-E1-07 | task queue

Base SHA: `e4d5f24bf6ad45602f053cf72a20d4af676d3efc`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: usage-policy manifest serialized; scope/authority code consumed by 08–12.

Tasks: T01 → T02 → T03 → T04 → T05; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Extract pure current-authority parsers | PLANNER-READY

DEPTH=PATCH

Requires: 01/02/06 joined; 03 route descriptor contract frozen (no dependency on inference package)
May write: `packages/usage-policy/src/dispatch-authority-policy.ts`, `packages/usage-policy/package.json`, `packages/story-engine/src/storyteller/dispatch-authority-policy.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/story-engine/src/storyteller/dispatch-authority-policy.ts`; `packages/usage-policy/src/usage-policy.ts`; [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §2
Algorithm: Move exact parser/availability definitions unchanged apart from relative imports; legacy file forwards old export, add compiled subpath. Preserve existing row/route map contracts and consumers. No domain source reader move.
Test: none — T05 owns compatibility check.
Negative: Old row parser still rejects route map mismatch and grant invalid expiry.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Add typed custody contracts and managed lock helpers | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/contracts.ts`, `src/encoding.ts`, `src/storage.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §1; `packages/commerce/usage-custody/src/schema/index.ts`; `packages/db/src/database.ts`; `packages/db/src/transaction/concurrency.ts`; [OPERATOR-QUALIFICATION-CONSTRUCTION §§1.1–1.2](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#12-transaction-entry-target-and-role-enforcement-ir-h01-if-e1-07t02-owns)
Algorithm: Implement typed structural ABI, canonical JSON/hash/bigint bounds, trusted role/target check and locked transaction helper with selected policy and static errors. Keep role composition private, no root mutable API. Exact global lock and ordered row helpers, no network in tx. Own full immutable ProtectedTargetIdentity/TrustedAuthority role ABI, verifyProtectedSession and validateProtectedSession; enforce entire effective-privilege matrix and method gate on every locked entry before financial rows, not just identity check.
Test: none — T05 pure helpers.
Negative: Commit-unknown distinct from confirmed rollback; no arbitrary actor strings or raw SQL causes. Wrong DB OID, excess column/table privilege or PUBLIC, unexpected membership/ownership, method/role mismatch and missing privilege all refuse before callback.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Resolve exact current authority and publish scope revisions | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/authority.ts`, `src/scope-policies.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §2; `packages/commerce/usage-custody/src/storage.ts`; `packages/usage-policy/src/dispatch-authority-policy.ts`; `packages/usage-policy/src/budget-policy.ts`; OPERATOR-QUALIFICATION-CONSTRUCTION §§1.1–1.2; WIRE-CONSTRUCTION §2.1
Algorithm: Implement complete exact grant/platform lookup, trusted route digests, independent scope pointer vector and plan hashing. Protected publish CAS validates stable key compatibility/retirement/history through history.ts contract, mandatory empty vs missing. Never uses generation-domain loader or copies caller plan. No enabling lane. Own pinned E1_SOURCE_DIGEST and shared computeGrantApprovalHash/verifyIssuedGrantApproval, used at bind/open/dispatch.
Test: none — T05 and 16.
Negative: Replacement grant missing budget cannot omit pointer; incompatible definition/retirement or wrong operator denies. Changed approved payer/purpose or sourceDigest refuses.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T04 | Project historical facts without duplicate expense | PLANNER-READY

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/history.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §2 history; `packages/story-engine/src/storyteller/window-accounting.ts`; `packages/story-persistence/src/storyteller/funding.ts`; `packages/commerce/usage-custody/src/schema/allocations.ts`
Algorithm: Implement bounded original-attempt reads and pure projection with stable key, actual dispatch time, unresolved across periods, current op counted once, completeness required. Use private verifier contract for legacy facts; missing provenance refuses, never classify by synthetic marker/zero. 12 supplies actual trusted legacy verifier. No mutation of history.
Test: none — T05 and 16.
Negative: Incomplete/unknown legacy facts deny instead of becoming nonmatching; cap overflow no partial sum.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T05 | Prove static authority and history discriminators | PLANNER-READY

DEPTH=PATCH

Requires: T04 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/test/authority.test.ts`, `test/history.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/commerce/usage-custody/src/authority.ts`, `scope-policies.ts`, `history.ts`; [CUSTODY-CONSTRUCTION](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md) §1–2; OPERATOR-QUALIFICATION-CONSTRUCTION §§1.1–1.2; WIRE-CONSTRUCTION §2.1
Algorithm: Use fixture records and pure validation/projector tests: same owner new grant, mandatory empty vs absent, wrong scope, conflicting version/route, expired and missing identity, two accounts same platform cap, policy revision change, historical dispatch vs allocation timestamp, unknown legacy classification, exact >2^53, row-limit refuses. Assert pure resolver/legacy forwarder behavior; no DB mock presented as SQL proof. Test pure full session matrix and method gate, altered approved tuple/registry; no actual role creation.
Test: repo root: `pnpm exec turbo run build --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test` (pure/source only). Then existing pure OBS00 authority tests from 01.
Negative: Missing mandatory scope and lower grant limit deny; duplicate facts not double-counted; no route mismatch reclassification. Wrong OID, role, excess column/table/PUBLIC, membership/ownership, missing privileges, wrong method.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
