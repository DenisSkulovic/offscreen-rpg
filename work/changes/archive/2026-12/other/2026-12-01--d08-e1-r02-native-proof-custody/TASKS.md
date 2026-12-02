# D08-E1-R02 | ordered task cards

Baseline `1990a421c2070db107f3428483692e1a27386fed`. Proposed, not dispatched. Serial T01 -> T02 -> T03 -> T04. [Change](CHANGE.md), [proof](PROOF.md).

## T01 | Real serving-scope observation

DEPTH=PATCH

Requires: verified Change predecessor postconditions and explicit commission.

May write: tools/api-integration/scripts/d08-native-owner.mjs; tools/api-integration/scripts/d08-native-owner.test.mjs.

Read: d08-native-owner.mjs::deriveRoleGraph, selectNativeApiTarget, observeNativeScope; d08-zero-barrier.mjs::classifyD08Inventory; d08-fixture-render.mjs::renderD08FixtureDocuments; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C4 (serving selection) only.

Algorithm: Remove impossible zero classifier and nonexistent launch env assumptions, compare both serving role graphs and fresh owner/session; optional phases and actual image/compile/process identity. Use real renderer graph and actual selected readiness observer with probe injection.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-owner.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Desired-one ordinary and selected graphs positive without fake classify; zero/old Pod/foreign marker/drift/optional active/unknown refuse.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T02 | Private plan, receipt and bootstrap physical custody

DEPTH=PATCH

Requires: same Change T01 receipt.

May write: tools/api-integration/scripts/d08-native-owner.mjs; tools/api-integration/scripts/d08-native-owner.test.mjs.

Read: d08-native-owner.mjs::readNativePlan, serializeReceipt, validateTransition, defaultReceiptFs, NATIVE_BOOTSTRAP; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C4 (file and bootstrap) only.

Algorithm: Strict token parser, descriptor private read, exact receipt CAS/transition/proof-code guards; fixed writable /tmp ESM module path with private symlink to existing workspace modules, digest/byte limits. Test exact bootstrap using benign module and temp filesystem, no live tool.


C4 file/authority and C7 closed shutdown witness: allow direct fault-uncertain -> disabled only with matching fault intent, actual replacement lock and exact host-created witness. No generic phase exception.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-owner.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Semantic duplicate key, symlink, UID, stale receipt/illegal transition, digest mismatch, malformed/oversize frame, missing module root refuse; no /app writes.

Additional required discriminator: Released old lock, stale prior or absent/mismatched witness refuse; normal fault cannot use shutdown transition.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T03 | Bounded wire and actual settlement

DEPTH=PATCH

Requires: same Change T02 receipt.

May write: tools/api-integration/scripts/d08-native-owner.mjs; tools/api-integration/test/helpers/d08-native-fixture.ts; tools/api-integration/scripts/d08-native-owner.test.mjs.

Read: d08-native-owner.mjs::readCapacity, defaultOpenExec, execNativeFixture; d08-native-fixture.ts::runFixtureCommand, runFault; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C4 (wire and capacity) only.

Additional exact anchor: d08-native-fixture.ts::runHttp; d08-native-owner.mjs::validateResult, validateTransition

Algorithm: Implement exact deadlines, terminal close/EOF, fresh target before proceed and after HTTP, capacity identity/privilege checks, durable uncertainty, same borrower and mandatory rollback/release/clean close. Preserve one actual client; no new native route.


Implement C4 deadline propagation, child settlement core/test-only resource seam, exact direct Service result producer/host validator, and C7 staged shutdown transport interface. The actual compiled helper tests live in existing owner.test.mjs after package build; no new source paths. T04 consumes exact observation shape, R03 binds physical callbacks and post-transport stop stage.

Test / source gate: `pnpm --filter @offscreen/api-integration build && node --test tools/api-integration/scripts/d08-native-owner.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: No effect before valid proceed; abort/drift/duplicate/extra frame/budget/failed close; lost ack remains uncertain; terminated without release cannot pass.

Additional required discriminator: Budget expiry across nested calls suppresses next dispatch/proceed; actual compiled admitted helper rejects changed borrower/rollback/client release/pool close/watchdog failure, no positive terminal before closure. Actual runHttp + host validation reject overflow, malformed UTF-8/BOM, missing fields and inconsistent bytes. Shutdown callback cannot settle until actual host finish; no old-lock CAS.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.

## T04 | Actual browser and HTTP proof predicates

DEPTH=PATCH

Requires: same Change T03 receipt.

May write: tools/api-integration/scripts/d08-native-browser.mjs; tools/api-integration/scripts/d08-native-browser.test.mjs.

Read: d08-native-browser.mjs::observeResponse, classifyMe, retainedReplacement, proveHttpAndBrowser; apps/api/src/modules/auth/identity.ts::IdentityController.me; apps/api/src/application/http/response.ts::statusForRefusal; [CORRECTIVE-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C5 only.

Additional exact anchor: d08-native-fixture.ts::runHttp (read-only producer, T03 owns changes)

Algorithm: Correct opaque ID, exact response/status/code and actual C2 evidence, GET/POST Origin distinction, required direct-service authority contrasts, no-renewal all sessions, controlled invalid response distinction. Closed raw host contrast ABI to R03; no arbitrary routes.


Consume C4 exact direct-Service envelope; derive JSON/code/marked only from observed text/marker, preserve actual headers and reject missing fields. Use same shape for rawWebContrast and bounded browser observations; no synthesized header evidence.

Test / source gate: `node --test tools/api-integration/scripts/d08-native-browser.test.mjs` from repository root in owned Change worktree. Source only, no live command. If the assigned module cannot compile or the predecessor contract differs, stop, do not improvise.

Negative discriminator: Valid native text ID passes, wrong numeric/coerced ID fails, missing service contrast fails, unobserved/safe-navigation-only C2 fails, exact negative response required; C2 before mutation.

Additional required discriminator: Exact expected direct refusal with canonical body; missing observation, forbidden header, oversize/invalid body, malformed marker/tag refuse.

Stop: material source/ABI/ownership mismatch, indispensable failed check, unsafe or unknown custody. No architecture decision, broader permission, unrelated rewrite or automatic native run.

Receipt: exact T-ID, owned paths/diff, result/exit and negative evidence, blocker or next; parent owns stage/commit/join.
