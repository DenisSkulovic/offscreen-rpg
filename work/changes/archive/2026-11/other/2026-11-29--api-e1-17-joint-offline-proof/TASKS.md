# API-E1-17 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](../../../../open/api-foundation/2026-11-29--api-e1-17-joint-offline-proof/CHANGE.md) · [SOURCE-MAP](../../../../open/api-foundation/2026-11-29--api-e1-17-joint-offline-proof/SOURCE-MAP.md) · [PROOF](../../../../open/api-foundation/2026-11-29--api-e1-17-joint-offline-proof/PROOF.md). Contract owners in [group](../../../../open/api-foundation/README.md). Sequential T01 → T02; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Joined custody regression | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: Only new `tools/dev-environments/test/dev-api-foundation-joint.test.mjs`; existing fixtures owned by prior Changes may receive narrowly scoped fixes via recorded custodian..
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-slot-startup.mjs`; `dev-lifecycle.mjs`; `dev-api-foundation-client.mjs`; 13–16 fixture contracts.
Algorithm: Construct injected end-to-end sequence from fresh attached slot: paired prepare -> zero Worker/API ack -> frozen handoff -> verified active session -> submit/ack/read -> park API then Worker -> retained warm. Negative failure after Worker ack, ambiguous API create, stale session, exact node identity drift, wrong Run, child close failure, journal fsync failure and read-only reconciliation. Observe registry bytes and actual injected command log, no effects after refusal, no clean release when unknown. Verify unselected retained zero and default Worker-only unaffected. No live shell/registry/cluster. Add bound journal replacement after acknowledged and unresolved intent, same-inode valid earlier prefix, stale or failed checkpoint CAS, fresh restart and recovery capacity; refuse warm activation/ready/exec and permit verified emergency park without lane release. Run both cross-role CAS directions with actual current snapshot, zero loser build/create. Test 16 proof-only mismatch and ordinary refusal distinct, unchanged intent and Run; do not simulate native PASS.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Final offline source gate | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: No additional runtime scope; coordinator executes assigned checks and records exact joined revision..
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: 08 PROOF; 09 PROOF; 11 PROOF; 12–16 PROOF; `tools/dev-environments/test/dev-api-foundation-joint.test.mjs`.
Algorithm: Run once on exact joined source, regenerate compiled outputs in isolated worktree, no remote install. Compare actual legacy API exports/default and release render/module graph with current preserved baseline including Next changes if landed. Verify production entry/probe/helper files compile, Worker pure profile closure, host/client split, no runtime imports beyond selected boundaries. Check all proof obligations and exact DER postconditions, no unknown source; record failures rather than suppress. Required native evidence remains NOT RUN.
Test: Run PROOF command block from root; no new failures and all assigned new tests pass.
Negative: No exposed default/release role, no new forbidden edge, no baseline failure silently waived.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
