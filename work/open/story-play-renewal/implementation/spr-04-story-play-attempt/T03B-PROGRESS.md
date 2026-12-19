# SPR-04 T03b progress (spec harness members)

Branch `change/spr-04-t03b`; files under `packages/domain/story-play/test/spec/`.

## Built

- `scripted-model.ts`: `newStoryteller`, `register`, `decodeWire`, `scriptedInvoker`: Models' real scripted transport and step invoker over the script. Step N answers the Nth distinct wire; an identical wire is a resend (`sends[i]++`). Step kinds: tools, unknown_outcome (supplier record unreadable), failure (HTTP 500), lost_response (stream breaks), conflicting_effect_ids (header id differs from stream id), different_committed_result (supplier record charges 0.5 vs 0.000123 streamed), advance_clock (applied when the next request registers).
- `attempt-driver.ts`: `createDriver(env)` with `storyteller`, `runAttempt` (faults before_send/after_send via the invoker wrapper, cancel via abort signal, after_seal/tool_unknown via hooks, record_input_fails/before_publish_commit via DB triggers keyed by a `harness_fault` table; an injected fault returns `interrupted`), `recover` (engine answer ended/running/unknown), `startedStory`.
- `usage-evidence.ts`: `deliverEvidence` (Usage `resolveAttempt` on the call's Usage attempt: settled = charged, released = not charged), `holdClearance` (an unresolved `usage_flag` on the latest Usage attempt, resolved on release).
- `harness.ts`: members wired; `inspection(developer)` over `loadInspection().createInspection` (null in release; audit failure by `auditFails`), `audits` filled by the audit sink.

## Contract T03a (attempt) and T04 (recovery) must provide

`src/renewal/attempt/index.js` exports `runAttempt(ports, attemptId): Promise<AttemptEnd>` and `recoverAttempts(ports): Promise<void>`; port types are in `attempt-driver.ts` (`AttemptPorts`: db, invoker, clock, execution, signal, hooks `afterSeal`/`afterToolsApplied(call)`; `RecoveryPorts`: db, invoker, clock, `lookupExecution`, `startAttempt`). The entry lets `FaultInjected` propagate. Loaded by variable specifier; until it exists every case fails with "not built".

## Not built

- `diagnostics`, `previewFails`, `diagnosticsFail` (T05); `provisionDurable` (T04).
- Nothing run against a database or the attempt (no entry yet): NOT RUN.

## Findings

- `target.ts` names no execution entry; the contract above is my addition: reconcile with T03a.
- `startedStory` passage text is `Passage <attempt index>.`; fine for the cases seen.
- `before_send` registers the request with zero sends at `prepareWire`, so `sends` is `[0]` as the spec expects.

## Verification

Spec tsconfig (`--noEmitOnError false`): only the missing inspection module. Story Play typecheck, eslint and prettier on the four files: clean. `pnpm check:structure`: PASS.
