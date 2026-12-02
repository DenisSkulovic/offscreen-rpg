# D08-E1-07 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03. Predecessors: none. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical environment/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Selection parser and owner route | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `tools/dev-environments/src/domain/d08-fixture.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/cli/dev-tilt.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/cli/dev-tilt.mjs`, `tools/dev-environments/src/domain/dev-worktree-registry.mjs`; [SLOT-CONSTRUCTION.md §S1](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Add --d08-fixture-file once only to up --instance attached parked registry v2, no new/reserve/optional selected roles. Owner-private regular nonsymlink bounded 4096 bytes strict JSON exact keys and slot/IDs, duplicate rejection; pass validated selection through buildTiltLaunchInput. No mutation here; actual parked/process/lease proof remains lifecycle.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Wrong command/version/slot, duplicate flags/keys, symlink, invalid IDs fail, no ambient activation.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Durable session and frozen handoff | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `tools/dev-environments/src/domain/d08-fixture.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/application/dev-lifecycle.mjs`; [SLOT-CONSTRUCTION.md §S1](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Closed d08Fixture metadata and canonical handoff shape from canonical owner. Derived path under existing sessionRoot/<slotId>/d08-<launchId>.json (owner-private dir, no symlink), exact SHA256 canonical field order UTF-8 JSON, atomic temp/fsync/readback, check namespace UID, exact record/lease/current pending or active phase. Existing pending attempt identity for launch, not second registry. Validate every read/write and preserve metadata; no enabled rendering in disabled phase.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Wrong hash/path/owner/phase, lost handoff/unknown read refuse; orphan alone never authorizes.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Codec and CLI tests | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `tools/dev-environments/test/d08-fixture.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `tools/dev-environments/src/domain/d08-fixture.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/cli/dev-tilt.mjs`, `tools/dev-environments/test/dev-environment-session.test.mjs`; [SLOT-CONSTRUCTION.md §S1](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Temp files only; strict codec, owner scope, pending/active/park-incomplete/disabled, corrupt or missing, mismatch, atomic write/readback failure, no secret/ID status. Verify old session codec unchanged.

Test / source gate: Run the exact commands in PROOF.md from repo root, after this card’s test files exist. All assigned discriminators must pass; no native action.

Negative discriminator: No partial record or fallback authority; ordinary selections preserve old semantics.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

