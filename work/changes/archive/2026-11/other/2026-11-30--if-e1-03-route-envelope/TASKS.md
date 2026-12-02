# IF-E1-03 | task queue

Base SHA: `5d2e36946ad2e9237a445d86e64c5d41bd7d001c`; latest: recheck. Change state: READY; not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: Workspace manifest/lockfile serialized with other branches; recheck pin closure.

Tasks: T01 → T02 → T03; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Activate package and fixed route descriptor | PLANNER-READY

DEPTH=PATCH

Requires: none
May write: `packages/ai/inference/package.json`, `packages/ai/inference/tsconfig.json`, `packages/ai/inference/src/route.ts`, `packages/ai/inference/src/index.ts`, `pnpm-lock.yaml`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/agent-core/package.json`, `tsconfig.json`; `pnpm-workspace.yaml`; [WIRE-CONSTRUCTION §1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#1-route-bounds-and-preflight)
Algorithm: Create ESM leaf and narrow exports matching existing grouped build convention. Direct pinned provider/Zod plus config/types/TS dev deps, no custody import until 14. Add immutable route descriptor and hash function from §1. Serialize exact lockfile importer update under shared lock (offline lockfile-only install, no version changes). Keep existing placeholders and app closures intact.
Test: none — T03 owns build/test.
Negative: No network client export, no secret env access or route fallback.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Implement bound projection and preflight validator | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/ai/inference/src/reservation.ts`, `packages/ai/inference/src/preflight.ts`, `packages/ai/inference/src/index.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/inference/src/route.ts`; [WIRE-CONSTRUCTION §1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#1-route-bounds-and-preflight); `packages/usage-policy/src/usage-policy.ts` limits
Algorithm: Implement integer upper-bound arithmetic, one/two-round vectors and all effective limit predicates with structural validated limits input, without importing legacy task. Implement strict pure observation validation for fixed public route, known account flags and expiry; no actual observation collection or paid authority. Export route and bound APIs only; preflight stays internal or exposed as validation-only, never trusted activation. Reject stronger physical residency need.
Test: none — source gate; T03.
Negative: Lower cap denies; ambiguous additional/private endpoint eligibility refuses, no policy bypass.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Prove fixed route and reservations | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/ai/inference/test/route.test.mjs`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/inference/src/route.ts`, `reservation.ts`, `preflight.ts`; [WIRE-CONSTRUCTION §1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#1-route-bounds-and-preflight)
Algorithm: Use one synthetic complete observation; assert direct 19815/tool 39630 and all quantities; expired/missing flags, second/private variant, price, route or feature mismatch, stronger consumer guarantee, old disabled cap and lower byte cap. Assert no real fetch or credential access, no claims about actual provider eligibility.
Test: repo root: `pnpm --filter @offscreen/inference build && pnpm --filter @offscreen/inference test`.
Negative: 19,814 per-round allowance denied, unknown ZDR denied; no clipping or discount.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
