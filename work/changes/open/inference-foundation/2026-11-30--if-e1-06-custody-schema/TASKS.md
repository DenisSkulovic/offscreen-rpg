# IF-E1-06 | task queue

Base SHA: `e4d5f24bf6ad45602f053cf72a20d4af676d3efc`; latest: recheck. Change state: Proposed. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: One migration/lockfile writer, reconcile D01/D04 and actual journal; no shared legacy schema writes.

Tasks: T01 → T02 → T03 → T04; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Activate workspace and authority schema | PLANNER-BLOCKED (draft; shared integration freeze and planner simulation pending)

DEPTH=PATCH

Requires: 02 joined; serialized migration/lockfile ownership, verify actual current journal
May write: `packages/commerce/usage-custody/package.json`, `tsconfig.json`, `src/schema/authority.ts`, `src/index.ts`, `pnpm-lock.yaml`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-SCHEMA](../CUSTODY-SCHEMA.md) §1–2; `packages/story-persistence/src/storyteller/policy.ts`; `packages/db/package.json`; `packages/story-persistence/src/storyteller/funding.ts`
Algorithm: Implement selected manifest/compiled subpaths and exact lane/scope revision/current/grant binding declarations, using actual existing exports. Keep operation binding forward ID without cyclic FK. No lane enablement, new roles or old table edits. Serialize importer update, offline lockfile only, no dependency upgrades.
Test: none — source gate; T04 proof.
Negative: Missing snapshot is not default empty; lane default stopped and disabled.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Declare operation and attempt identities | PLANNER-BLOCKED (draft; shared integration freeze and planner simulation pending)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/schema/operations.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-SCHEMA](../CUSTODY-SCHEMA.md) §1,3; `packages/commerce/usage-custody/src/schema/authority.ts`; `packages/story-persistence/src/storyteller/funding.ts`
Algorithm: Implement exact columns, vector expansion, CAS/state constraints, composite run-account and immutable native tuple, partial active/outstanding uniqueness, no cyclic insertion. Use selected bytea exact opaque identity codec and UUID namespace. Ensure actual overrun representable and closed rows cannot retain reserve. No runtime writes.
Test: none — T04.
Negative: Wrong run-account FK, duplicate native tuple or second active operation cannot satisfy schema.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Declare budget projections and claim ownership | PLANNER-BLOCKED (draft; shared integration freeze and planner simulation pending)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/commerce/usage-custody/src/schema/allocations.ts`, `src/schema/index.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-SCHEMA](../CUSTODY-SCHEMA.md) §4; `packages/commerce/usage-custody/src/schema/operations.ts`; `packages/story-persistence/src/storyteller/funding.ts`
Algorithm: Implement stable-key PK and composite FK, state/dispatch-time constraints, claim issuer+bytea unique owner XOR, unique owner FK, no cascade. Export exact nine declarations. No legacy data import.
Test: none — T04.
Negative: Two claims for same generation or one claim with both/no owners violates constraints.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T04 | Register, generate and check migration | PLANNER-BLOCKED (draft; shared integration freeze and planner simulation pending)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition
May write: `tools/db-migrations/src/registry/inference.ts`, `index.ts`, `tools/db-migrations/package.json`, `packages/db/migrations/<new SQL and snapshot + journal append>`, `pnpm-lock.yaml`, `packages/commerce/usage-custody/test/schema.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [CUSTODY-SCHEMA](../CUSTODY-SCHEMA.md) §5; `tools/db-migrations/src/registry/index.ts`, `package.json`; `packages/db/migrations/meta/_journal.json`
Algorithm: Add direct schema registry/dep, update importer under lock; run existing generator against actual joined journal; add disabled singleton seed in new SQL only. Add source tests getTableConfig and generated SQL predicates; inspect exact historical diff no changes to prior entries. No migration apply or privilege grants.
Test: repo root: `pnpm exec turbo run build --filter=@offscreen/db-migrations... && pnpm --filter @offscreen/db-migrations generate --name inference_foundation_e1 && pnpm --filter @offscreen/db-migrations check:history && pnpm --filter @offscreen/db-migrations check:schema`; then repo root: `pnpm exec turbo run build --filter=@offscreen/usage-custody... && pnpm --filter @offscreen/usage-custody test` (pure/source only).
Negative: Existing historical files byte-identical; schema/journal drift or missing claim uniqueness fails; no DB connection.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
