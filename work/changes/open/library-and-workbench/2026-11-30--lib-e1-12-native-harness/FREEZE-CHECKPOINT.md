# LIB-E1-12 freeze checkpoint (2026-12-02, owner development freeze)

**Not accepted, not joined, not archived.** Branch `change/lib-e1-12-native-harness`; target `implementation/library-and-workbench` unchanged at `5c2c0ec161551d29fe3f1b8d258f11defe8c2fd4`. All native proof (LIB-A2–A8) NOT RUN. Offline source only; no native/DB/K8s/provider activity occurred.

## Implemented (committed, each with focused offline tests passing when committed)
- R12-07 residuals: shared decoder `native-errors.ts` (20d93a3b7); control PID discriminator, timeout vs cancellation, full-row snapshots (0fa450e8c).
- R12-08: max-groups seed port and exact accounting (05caf73ac); reduced budgets 32/97 (+32 losing key, owner-approved), races, port wired (020415b77); per-op caps (bdd631ef0); over-cap witness, changed-result seam, selected two-attempt measurement (25a88821a; 515-test receipt).
- R12-08e worst-shape families: opening/reference (da3ab1723), mutation (380f21cd5), passage (fc3801758), aggregate judge + witnesses (436ca1d45).
- R12-09: exact queryMembership SQL, totals, identity separation (840212b66); catalog + Story witness (72aff151c).
- R12-10 partial: journey steps 1-2 executors (8f7e80196).

## Incomplete / known gaps
- R12-10: journey steps 3-9 have no executors (HOLD no-executor); step 3-5 work is an UNFINISHED WIP in `native-journey-steps.ts` / `native-journey-steps.test.mjs` committed in this checkpoint; **focused tests were FAILING at freeze** (reported by the worker; not re-run by the parent). Receipt aggregation from the runner (`priorReceipts` feed), NATIVE.md update, final build/test/typecheck gate: not done.
- Escaped-owner witness not wired (opening worst-shape); live-recording ordinal-6 pin for passage not done (hand-written sequence pin only); shelf selector/resolveShelf anchor verification (R12-09 item 3) HOLD.
- Generic `races` getter polish and other Medium/Low items not recorded at the technical owner.

## Unverified / risks
- Policy name `library.fixture-reserve` is test-defined; DB acceptance of 32/97/maxBytes, 40-entry over-cap witness, whole-row `::text` snapshots (volatile columns), two-attachment opening with rules release, SQL written from schema.ts: all unverified natively.
- Decoder behavior change: mutation/capacity/history fixtures now see through `db:application`.

## Last verified results (parent re-runs)
8f7e80196: build:fixtures clean; 245/245 on native-journey-steps, journey, runner, seeds, capacity, errors. Earlier gate at 25a88821a: 515/515. No run after the WIP edits.

## Custody
Unjoined branch for the integration custodian: `change/lib-e1-12-native-harness` (checkpoint SHA recorded in the freeze receipt). Owned resources: none provisioned; no native infrastructure touched.
