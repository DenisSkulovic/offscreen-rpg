# DOM-E3-03 | Stop fresh work after erasure, retain settlement

**Standing:** PROPOSED DRAFT; construction planning in parallel with focused design confirmation by owner direction 2026-12-08. No task is commissioned or declared Ready. Design source `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; bind the reviewed/ratified corrected candidate and current main at the plan review. Branch `change/dom-e3-03-erasure-and-paid-steps`; target `implementation/story-play-reconstruction` (proposed, create only after commission).

**Outcome:** H01 locked forward authority, input/result custody and marker lifetime; mechanically narrow Models step signature without changing paid algorithm.

**Scope and exclusions:** Bind/fences, step capture/T1/T2/B/readback, native erasure recovery, Models execution signature and exclusive tests. Activity composition gate owned by 04; grep snapshot by 02. Do not alter Usage, permit algorithm, existing sealed disposition or recovery capacity selection.

**Dependencies:** T01/T02/T04/T05 independent authoring; T03 after T01/T02 and T05 contract (generate-step sole writer); T06 focused tests against planned postconditions. H01 joint proof also requires 02 T02 and 04 activity gate. [Group register](../README.md) owns source/acceptance edges, shared files, dispatch and branch custody. No runtime exposure, provider calls, migrations, new dependencies or unassigned Changes.

**Route:** [TASKS](TASKS.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). Read only selected card and named anchors. Design authority: [E3](../../../../designs/open/game-domain-decomposition/E3-STORY-PLAY-RECONSTRUCTION.md), [allocation](../../../../designs/open/game-domain-decomposition/E3-FILE-MAP.md). Direct shared fixture changes belong only to DOM-E3-00. Final path/export migration belongs only to DOM-E3-06. Semantic edits in this packet use current source paths except explicitly named private additions. Preserve current public interfaces until the coherent final integration, except explicit internal retirement and Models signature change. Do not retain obsolete implementations as compatibility paths.

**Scale:** Six cards, one atomic H01/Models caller custody cluster; separate write sets except explicitly ordered dependencies; Models and recovery can author while fence/steps progress. Estimates of edit effort are not test or cost receipts. Joint proof and actual footprint belong to the acceptance lead under the group register. Update actual owning README/technical references at the 06 integration; do not rewrite historical review/evidence. Record own actual diff, tests, limitations and receiving proof boundary; archive under the established lifecycle only after the assigned Change gate is satisfied.

## Finding routed from RH08-05: execution acceptance before result persistence

**Source (`c26197511`).** `stepOperation` (`packages/ai/models/src/execution/execute-generation.ts`, observation built near `stopCode`) can pass `settleAttempt` an observation with `result: 'accepted'` together with `stop: 'quantity-invalid' | 'quantity-overrun' | 'cleanup-unconfirmed'` and `cleanup: 'unconfirmed'`. The normal Models return then refuses that step (`unknown` or `refused`). Story Play's `settleAttempt` (`writing/steps/generate-step.ts`, parameter `seen`) never reads `seen.stop` or `seen.cleanup`, so it persists the accepted output as for a confirmed step. If the Activity response is lost after that commit, `recoverStep` (`writing/steps/recover.ts`) returns the stored answer or proposals as an ordinary observation, so the turn can continue where the Models return would have stopped it.

**Not established:** whether an unconfirmed cancel can leave the provider stream open so the final charge is low; Usage's handling of that case was not verified. Financial settlement of the measured cost is a separate decision from acceptance of the output.

**Proposed correction (owner of this Change decides):** one authoritative execution-acceptance decision made before the result is persisted, from the same observation Models used. Persist only accepted output, keep settling the measured cost independently, and let recovery read that stored decision. No new recovery framework. Witness: a settled step with `stop` set, then a lost Activity response, must recover as not accepted.

