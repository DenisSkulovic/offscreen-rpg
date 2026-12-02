# IF-E1-01 | task queue

Base SHA: `7107171058de7bc4d02c204d2d2631f3ed83a875`. Change state: commissioned; selected task T01. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: `packages/usage-policy/package.json` (exports only); serialize manifest edits.

Tasks: T01 → T02; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Move resolver and expose exact compatibility path | PLANNER-READY

DEPTH=PATCH

Requires: none
May write: `packages/usage-policy/src/usage-policy-resolution.ts`, `packages/usage-policy/package.json`, `packages/story-engine/src/storyteller/usage-policy-resolution.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/story-engine/src/storyteller/usage-policy-resolution.ts` full; `packages/usage-policy/src/usage-policy.ts` schemas; `packages/usage-policy/package.json`; [POLICY-CONSTRUCTION §1](../../../../open/inference-foundation/POLICY-CONSTRUCTION.md#1-extraction-and-exports)
Algorithm: Copy the implementation and type definitions unchanged apart from the relative schema import. Add matching compiled subpath export, replace the source module with the one forwarding export. Preserve V1 schemas, old consumers, route intersection, minimum-limit arithmetic and denial result. No new dependencies or lockfile change required by export-only manifest edit.
Test: none — source gate; T02 owns compiled verification.
Negative: No alternate resolver or forwarding import back to Story Engine.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Prove policy and compatibility behavior | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/usage-policy/test/usage-policy-resolution.test.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/usage-policy/src/usage-policy-resolution.ts`; `packages/usage-policy/test/usage-policy.test.ts`; `tools/api-integration/test/usage-policy.test.ts`; `packages/story-engine/src/storyteller/usage-policy.ts`
Algorithm: Add local explicit synthetic valid profile and restriction fixtures. Assert allowed exact min limits incl money strings, disabled source, prohibited route and funding mode, window/source order, lower generated limit adjusts reasoning limit. Build existing Story Engine dependency closure to resolve forwarder; execute unchanged integration pure tests. Preserve legacy source and public import paths.
Test: repo root: `pnpm --filter @offscreen/usage-policy build && pnpm --filter @offscreen/usage-policy test && pnpm exec turbo run build --filter=@offscreen/story-engine...`; then `node --test tools/api-integration/legacy-engine-tests/obs00-b-current-authority-contract.test.mjs tools/api-integration/legacy-engine-tests/obs00-b-fail-closed-authority.test.mjs` (these pure files, no live tests).
Negative: Disabled/route/funding refusals and min money comparison; legacy direct compiled imports resolve.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
