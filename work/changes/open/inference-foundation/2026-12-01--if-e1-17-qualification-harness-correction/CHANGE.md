# IF-E1-17 | Correct the IF-E1-16 qualification harness before live execution

**Status:** READY for construction-readiness inspection; not commissioned. Owner decisions recorded 2026-12-01: persist on the implementation branch; narrow §4 amendment `--scope sql|native|all` (default `all`; scoped success is `PARTIAL`); executor Claude Code. **Baseline:** `implementation/inference-foundation` at `606b7f5cc649505b980ec205604d91ba11addafc` (main at `8126d19c7` when drafted; unrelated). **Authority:** accepted architecture and [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md) §§2–5; no redesign. **Target:** `implementation/inference-foundation`, own `change/if-e1-17-qualification-harness-correction` worktree.

**Outcome:** The qualification harness composes the real joined APIs, every group discriminates the fault it names, resource and evidence custody cannot report PASS when ambiguous, and the owner can run one admitted live qualification with a realistic chance of an honest first result. Source and offline proof only. No live SQL/native, credential, provider, funding or deployment.

**Write ownership (whole Change):** `tools/verification/suites/packages/inference/{fixture-db,sql-cases,native-cases,qualify}.mjs`, `qualify.test.mjs`; `packages/ai/inference/test/native/typed-inference.workflow.ts` (only if T02 needs a hook); `work/changes/open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md` (§5.2 signature table and §4 timing only); this packet. Nothing else. No production source, no migration, no package manifest change (verification already has every direct dependency; if one is missing STOP).

## Confirmed findings (source-verified at the baseline)

| ID | Sev | Finding | Evidence | Decision |
|---|---|---|---|---|
| Q01 | High | Live native context is never composed. Cases need `{native, sql, harness, fake, workerModule}`; `acquireNative` returns the namespace fixture only. No SQL fixture, no fake-fetch controller, no joined custody for native. | `qualify.mjs` liveDeps.acquireNative; `native-cases.mjs` makePlugin/startRun/dbReceipts read `ctx.harness/sql/fake/workerModule` | T02 |
| Q02 | High | `h.close` is declared twice in the returned object; the disposer (last) overwrites operation close, so every `h.close(s,…)` disposes DB handles and never closes an operation. Also `authorityFor.verifyTerminal` is `null`, so a runtime terminal close always refuses `not-terminal`, and deadline closes are sent to the runtime `closeOperation` (terminal-only) instead of operator `closeAbandonedOperation`. | `fixture-db.mjs` shorthand `close` in return list + final `close: async …`; `sql-cases.mjs` lines using `h.close(…, {reason:'deadline'})` | T01 |
| Q03 | High | Settlement evidence digest omits `{attemptId, wireHash, transport}`; production hashes the whole object, so every harness settlement is refused `invalid-receipt`. Observations are hand-built, not produced by the real normalizer. | `fixture-db.mjs settle`: `sha256CanonicalJson(ob)`; `settlement.ts:200` | T01 |
| Q04 | High | SQL authority uses a fabricated route (`fixture-route` hash, `fixture-model-v1`, `fixture-provider`, `wireBytes 512`). The real guarded plugin binds `inferenceRouteHash`, `openrouter:gpt-4o-mini-openai-e1`, `openai`, so reserve/dispatch refuse `route mismatch`. No production code builds a custody `RouteAuthority` for the real route, so the fixture must. | `guarded-model.ts:155`; `route.ts`; grep: no custody/usage-policy source references the E1 route id | T02 |
| Q05 | High | Timeouts are `Promise` wrappers; work keeps running into release and the next group; late acquisition is orphaned. | `qualify.mjs bounded()` | T05 |
| Q06 | High | `raceCloseDispatch` is sequential; because verifyTerminal is null, close always refuses, so the "unsafe release" assertion is vacuous. | `fixture-db.mjs raceCloseDispatch`; `sql-cases.mjs` reservation-dispatch | T03 |
| Q07 | High | Four "DB-executed" entries call the fence helper and then write, which proves only the helper. Ten entries are string greps. | `fixture-db.mjs legacyMutatorMap`, `SITE()` | T04 |
| Q08 | High | Journal append failures are swallowed; final check is `ok && records>0`; file is opened append-mode, not exclusive; no fsync/chain; no correspondence to resources. | `qualify.mjs note()`, openJournal; `fixture-db.mjs openResourceJournal` | T05 |
| Q09 | Med | `rejects()`/`refusedOrThrows()` accept any exception (TypeError, connection loss) as the expected refusal; role-session denials not tied to SQLSTATE 42501. | `sql-cases.mjs` helpers | T01 |
| Q10 | Med | `asRole` creates a Pool per call and never ends it; `stopAndDrain` leaves cached custody objects on closed DBs. | `fixture-db.mjs` | T01 |
| Q11 | Med | Offline qualify.test.mjs proves import inertness and runner logic with fake adapters only; it never constructs the real composed adapters or checks the live wiring (`liveDeps`, native context). | `qualify.test.mjs` | T05 |
| Q12 | Med | Closure build lacks story-engine, tools/chamber, tools/inference-custody; `legacyMutatorMap` imports their `dist`. §5.2 table lists three signatures that differ from source. | T04 report; `executeManagedTransaction` arity 4, `createDatabase` 3, `verifyIssuedGrantApproval(input)` | T04/T05 |
| Q13 | Low | Native cases use `fake` with an unspecified mode contract; unknown-mode must reject on abort; fake response bodies unspecified. | `native-cases.mjs` header comment | T02 |

Preserved, not findings: lost-COMMIT-ACK proxy and pooled-fault design, atomic §5.1 activation algorithm, inert imports, group ids, registry equality proofs.

## Dispatch

T01 → T02 → T03 → T04 → T05. Serial; one worker at a time; shared files serialize. Cards in [TASKS.md](TASKS.md). Contract amendment: OPERATOR-QUALIFICATION-CONSTRUCTION §4 (scope argument) recorded in this commit. Owner procedure draft: [OWNER-PROCEDURE.md](OWNER-PROCEDURE.md) (not authorized).
