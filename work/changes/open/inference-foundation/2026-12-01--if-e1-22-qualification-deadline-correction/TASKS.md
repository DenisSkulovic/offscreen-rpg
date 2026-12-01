# IF-E1-22 | Dispatch cards

H = tools/verification/suites/packages/inference. Requires IF21 accepted source join, exact role/fixture postconditions. One bounded worker at a time. No broad investigation by worker.

## T01 | Runner absolute deadline and evidence (CODE)
May write H/qualify.mjs runner/bounded/final/correspondence/summarize, H/deadline-control.mjs (new), H/qualify.test.mjs runner timing/receipt tests. Read EXECUTION §1, qualify.mjs::createQualificationRunner/verifyJournalCorrespondence, qualify.test.mjs::makeTimers/fakeDeps. Implement absolute same-clock phases, state machine, elapsed receipt, no late success/overlap. Keep existing resource adapters functional until T02/T03; focused fake runner tests at this card, complete suite T04. Report exact private control ABI and any expected temporarily incomplete adapter. No live effects.

## T02 | Command and SQL fixture control (WIRING)
Requires T01 control. May write H/qualify.mjs::createCommandAdapter/liveDeps.acquireSql, H/deadline-control.mjs phase adapter helpers, H/fixture-db.mjs setup/checkpoints/port/cleanup registry, H/qualify.test.mjs related tests. Read EXECUTION §2; actual source anchors SOURCE-MAP including shared Docker owner `runBounded`, create and release. Implement clamped command timeouts, actual partial create ID custody, strict cleanup absence discriminator, same control throughout owned SQL and new effects, independent cleanup control. No role grant or IF21 behavior change, no shared owner edits. Real fixture setup error seam and command tests; node --check changed. Stop if shared owner result cannot represent required custody; no deletion by planned name.

## T03 | Native phase and owned cleanup control (WIRING)
Requires T02. May write H/qualify.mjs::liveDeps.acquireNative/devTarget, H/native-cases.mjs, H/qualify.test.mjs native composition/expiry tests. Read EXECUTION §3; actual namespace owner injection and createNativeFixture/startRun/makePlugin/cases. Propagate same deadline and clamped rich command, guard all new fixture/native effects, preserve acknowledged ownership and fresh cleanup. Tests actual composed seam and fake provider, late acknowledgment/ignored abort. No shared platform edit or production behavior. Node --check changed; full suite T04.

## T04 | Joined offline proof and contract reconciliation (PROOF)
Requires T01–T03. May write H/qualify.test.mjs focused integrated proof corrections and `OPERATOR-QUALIFICATION-CONSTRUCTION.md` §4 timing clarification; parent may return identified in-scope defect to owning card, not redesign. Run PROOF final gate; actual provider-free fakes only. Preserve 25/5 registry and prior proofs, record observed results, archive/join/publish normally after assigned gate. Source acceptance Pass 02 and real qualification separate.
