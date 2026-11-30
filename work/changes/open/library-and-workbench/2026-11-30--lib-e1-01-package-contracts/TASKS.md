# LIB-E1-01 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: none. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Activate isolated package scaffold | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/package.json`, `packages/domain/library/tsconfig.json`, `packages/domain/library/src/contracts/index.ts`, `packages/domain/library/src/server/index.ts`, `packages/domain/library/src/persistence/index.ts`, `pnpm-lock.yaml`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/foundation/document-versioning/package.json; packages/foundation/document-versioning/tsconfig.json; pnpm-workspace.yaml; CONTRACT §1; CONSTRUCTION §1.

Algorithm: Create private package and exact three export paths; empty typed entry modules until their assigned owners land; pinned dependencies and workspace config as specified. No root/wildcard export, app import, workspace-glob change or runtime composition. Serialize lockfile update.

Test / source gate: Source gate; T04 owns compiled proof.

Negative discriminator: No legacy package edits or production dependency edge.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement identity, knowledge and path validation | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/contracts/identity.ts`, `packages/domain/library/src/contracts/knowledge.ts`, `packages/domain/library/src/contracts/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§2–3; SCHEMA §§3–4,6; packages/foundation/document-versioning/src/model.ts::RevisionRef,Content; CONSTRUCTION §1.

Algorithm: Implement strict discriminated DTO schemas, root/view/handle/metadata/grant/evidence/range/continuation rules, exact UUID and digest identities and bounds. Portable UTF-8 scalar/path validation with TextEncoder, no Node runtime. Fixed role/authority/visibility combinations, no caller authority. Export exact named types and parsers. Capture own data without invoking untrusted accessors; raw transport parsing is outside E1.

Test / source gate: Source gate; T04 tests.

Negative discriminator: Unknown fields, invalid Unicode, role mismatch, reserved path, wrong view/version or unsafe integer reject.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement Workbench contracts and exact commitments | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/contracts/workbench.ts`, `packages/domain/library/src/contracts/index.ts`, `packages/domain/library/src/server/identity-codec.ts`, `packages/domain/library/src/server/index.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§4–5; SCHEMA §4; SCHEMA §6; CONSTRUCTION §1.

Algorithm: Implement discriminated mutation/receipt/seal/private refs; server constructs fresh fixed-array tuples for all named commitments, exact tag/order/sorting, UTF-8 JSON.stringify SHA-256, canonical byte equality. Export only trusted mutationCommitment from server; other codecs private. Preserve D01 tuple shape and nominal separation; no private D01 imports.

Test / source gate: Source gate; T04 tests.

Negative discriminator: Changed fence/stage/scope/request body changes digest; swapped namespace or commitment domain cannot compare equal.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Prove portable DTO and commitment boundary | PROPOSED

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/contracts.test.mjs`, `packages/domain/library/test/commitments.test.mjs`, `packages/domain/library/test/export-closure.test.mjs`, `packages/domain/library/src/server/compatibility-types.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/contracts/index.ts; packages/domain/library/src/server/identity-codec.ts; SCHEMA §4; PROOF LIB-A1.

Algorithm: Add independent literal golden bytes/digests and discriminators from schema specimen, compile-time bidirectional type compatibility using type-only D01 import in server-side type proof (do not export it from portable contracts); check compiled import closure and package export map. Negative import attempts for root/private modules.

Test / source gate: Repo root: pnpm exec turbo run build --filter=@offscreen/library...; pnpm --filter @offscreen/library test (offline node tests).

Negative discriminator: No Node/DB/provider/Temporal runtime closure in portable exports; hostile/malformed DTO refused.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
