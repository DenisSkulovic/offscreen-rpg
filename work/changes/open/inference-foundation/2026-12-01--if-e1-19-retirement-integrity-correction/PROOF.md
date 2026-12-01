# IF-E1-19 | Assigned proof (NOT RUN)

| Gate | Expected | Negative |
| --- | --- | --- |
| T01 exact transition | original definition, DB timestamp, permanent marker/hash/receipt, CAS | omission/mutation/reuse/invention/stale revision/same-revision alias/version mismatch; no write |
| T02 verified retirement | quiescent and expired exact history; prior marker can coexist with later active operation and unrelated revision | unresolved liability even aged; in-window attributable settled; unknown attribution; nonterminal legacy; positive U/P; equivalent new ID cannot reset |
| T03 actual SQL discriminator | open refusal, settled-current refusal, actual DB expiry success, exact old charge, prior marker permanent and subsequent legal new definition | all exact negatives with unchanged pointer and immutable revision rows; no raw writes, no missing retired-ID proof |

T02 command in TASKS. T03 root: `pnpm --filter @offscreen/usage-custody test`; `pnpm --filter @offscreen/inference-custody-cli test`; `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`; changed MJS `node --check`, `git diff --check`. Rebuild affected compiled dependencies if T03 modifies typed code (otherwise T02 build is current). Exact command/result/SHA receipt; no tests reported passed here. Joint final offline closure reconciles IF17 assigned proof and all successor changes; owner separately authorizes actual SQL/native runner, maintains existing 1800s ceiling, 60s reserve, 120s cumulative group and custody contract. No production activation, no paid calls, no deployment. IF18 25 fixtures and 5 native groups still NOT RUN. Source closure not final Design acceptance.
