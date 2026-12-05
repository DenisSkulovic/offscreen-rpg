# First-playable set | Independent review 01 and dispositions

**Review:** independent challenge of CAM E1-FIRST-PLAYABLE, LIB E1-MANAGED, STO E1-PROFILES, FND FIRST-CONSUMER and the DOM OWNERSHIP-MAP at `main` `868d0bae6`. The reviewer was a fresh agent with no author context: it was given the documents and governing rules, not the author's conclusions. It did document and source inspection only. **Verdict: NOT DEFENDED** (1 High, 8 Medium, 5 Low).

**Dispositions:** by the Wave V central owner, 2026-12-05. Corrections are applied in the commit that publishes this record. A focused re-review of H1, M1, M2, M3 and M8 follows before the owner briefing.

| ID | Finding (short) | Disposition |
| --- | --- | --- |
| **H1** | Recovery of a lost Activity has no driver and no fence. A slow attempt can be declared failed, a retry opens, then both spend and the superseded attempt can publish | **Fixed.** CAM §5 adds an explicit attempt state machine. Every effect (T0, T2, seal) re-checks `status='running' AND run_id=<own>` inside the finance-first transaction, and recovery fences by moving the attempt `running → unknown` under the story lock *before* reading Usage. Drivers: the Workflow catches Activity failure and runs a non-effectful `resolveAttempt`; the reconciliation Schedule also scans stale `running` and `unknown` attempts |
| M1 | Operation status `failed` vs Try again then publish (`pending`) mismatch; retry key has no uniqueness or digest | **Fixed.** Operation status is only `pending`/`published`; the failure state lives on the attempt. The retry key is unique and has a request digest |
| M2 | A sealed proposal rejected at publish is stuck; a deterministic failure loops forever | **Fixed.** One shared `validateProposal`, plus a `sealed → failed (publish_rejected)` transition. Failure codes split retryable from blocked (`profile_unavailable`, `insufficient_funds`), and a blocked code offers no paid retry. **Remaining E1 limitation:** a story whose built-in is taken down cannot continue until profile switching arrives; recorded for the owner |
| M3 | Context arithmetic fails (escaped notes); no mapping onto the actual Agents caps (`missionInputBytes` 2 KiB, lower-only overrides); no output-token field; wrap-up instruction on a single step | **Fixed.** Notes are bounded by serialized bytes. FND §3 maps W1 to one `userInput` story packet. The Agents changes are marked **required**: a trusted ceiling, a `finalOutputTokens` value, and suppressing wrap-up when a definition is single-step |
| M4 | Try again consent not bound to a price | **Fixed.** The attempt stores the accepted maximum and price revision; T0 refuses a larger envelope |
| M5 | Try again reads Usage under the story lock (lock order, AUTHZ-M02) | **Fixed.** `tryAgain` reads only the attempt's `failed` state, which recovery writes after settlement |
| M6 | Failure payloads may carry private text into Workflow history | **Fixed.** Activities throw only code-bearing `ApplicationFailure` with no message text; the sentinel scan covers the failure, timeout and lost-Activity paths |
| M7 | C11 exempts a ratified AUTHZ-D01 rule without amending it | **Fixed.** C11 is scoped to platform-owned built-ins in E1 (no change to the ratified rule, since built-ins are public). The broader rule is a **proposed AUTHZ-D01 amendment** carried by AUTHZ-D02 for owner ratification |
| M8 | Needless critical-path complexity: managed collection and configuration revisions; `Manager` is a forgeable value | **Accepted in part.** The managed collection **leaves the first playable**: passage and notes become immutable `TextVersioning` refs on the publication row. Collections later backfill versions that point at the same refs, so nothing migrates text. `story_configurations` is deferred, and the operation captures the profile pin. **Kept:** `story_members`, because the owner explicitly directed explicit participation from the first implementation (2026-12-05), and the two packages (C3). LIB E1-MANAGED stays as the later design, with a manager-binding note added |
| L1 | Outline costs one object read per prior passage | **Fixed.** A bounded `outline` line is stored on each publication |
| L2 | Prompt "opening only or always" ambiguity; no per-paragraph bound | **Fixed.** The prompt is always included; passage ≤ 24,000 UTF-16 units total; output tokens sized to match |
| L3 | Schedule policy unspecified | **Fixed.** Overlap SKIP, catch-up one interval, start deadline 15 min after admission |
| L4 | Insufficient funds looks like a generic failure | **Fixed.** Distinct failure codes |
| L5 | Mutable configuration pointer contradicts the "no mutable pointer" claim | **Resolved** by M8: no configuration pointer in E1 |

## Re-review 02 (focused, at `9649b9d23`)

A fresh independent reviewer closed M1, M4, M5, M6, M7 and M8 and partially closed H1, M2 and M3. Verdict: **NOT DEFENDED**, because of two new High findings, both local. Dispositions (central owner, 2026-12-05), applied in the commit that publishes this section:

| ID | Finding | Disposition |
| --- | --- | --- |
| **N1** (High) | `checkAttemptLive` read without a lock: the fence could commit, then readback finds no envelope, then T0 commits → concurrent spend | **Fixed.** `checkAttemptLive` reads the attempt row `FOR SHARE`, so the fence UPDATE waits for T0/T2 commit. The fence transaction touches only the story lock and the attempt row, never Usage. Proof case added |
| **N2** (High) | A `sealed` attempt whose worker died before publishing had no driver; the `unknown → sealed` row was unreachable | **Fixed.** Reconcile and `resolveAttempt` publish stale `sealed` attempts through the idempotent `publish` (no own-Run requirement). Unreachable row removed. Every non-terminal state now has a driver |
| N3 (Medium) | Budget computed on single encoding; the packet is double-encoded (worst case ≈ 300 KiB > 256 KiB); other Agents caps unnamed | **Fixed.** Figures restated after both encodings; notes ≤ 16 KiB UTF-8; ceiling 320 KiB (worst case 296 KiB); `missionInputBytes`, `instructionsBytes` and `initialBytes` named. Structured parts are allowed as an alternative, with remeasurement |
| N4 (Low) | Outline wording mismatch; two timeout constants | **Fixed:** stored `outline`; single `TURN_ACTIVITY_TIMEOUT` |
| N5 (Low) | The Activity's own failed write was not listed under the fence | **Fixed:** listed explicitly |
| Low | Orphaned text refs after a rolled-back publication: retention/erasure | **Recorded** for the account-erasure lifecycle (AUTHZ-D02 open edges); harmless and unreachable in E1 |
| Unknown | Usage treats a T2-committed, in-flight send as unresolved | **Relied on** per FND §9/§10 ("committed unresolved exposure retained"). To be verified in Usage source during construction planning |

## Re-review 03 (narrow, at `5df2d58a8`)

**N1 CLOSED** (no deadlock, no concurrent spend; READ COMMITTED re-evaluation correct). **N2 CLOSED** (idempotent publish serialized on the story lock; every non-terminal state driven). **N3 OPEN**, plus **N3b** (High), N6 and N7 (Medium). Verdict NOT DEFENDED. Dispositions (central owner, 2026-12-05):

| ID | Finding | Disposition |
| --- | --- | --- |
| N3 | Agents escapes the packet three times (wrapper plus measure): worst ≈ 423 KiB; the 128 KiB raw cap refuses the max prompt; token limits unnamed | **Fixed by method change:** sizes are measured with Agents' own function, not hand arithmetic. Caps: `missionInputBytes` 256 KiB, `initialBytes` 512 KiB. All `TurnLimits` named (`maxSteps` 1, output 32,000/33,000, input = window − 33,000) |
| **N3b** (High) | A legal input can be refused after the slot is consumed | **Fixed:** an invariant (mandatory ≤ 448 KiB by the real measure) is checked at `startStory` before any insert and in `validateProposal`. Prompt and profile are immutable in E1, so it cannot break later |
| N6 | Bytes are not tokens | **Fixed / accepted:** a token preflight at `startStory` where a local tokenizer exists; otherwise a defined blocked outcome `context_too_large` (no spend, readable, honest message). Accepted E1 limitation, adversarial input only |
| N7 | Usage cannot import Story Play | **Fixed:** an injected liveness port; recovery's Usage readback runs in its own transaction, outside the story lock |

## Re-review 04 (narrow, at `a2539ce85`)

N7 **CLOSED**; N3 partially closed; N6 partially closed; **F1 (High):** the invariant checked only the assembled cap, so control-character notes (raw ≈ 285 KiB > 256 KiB) could pass and then dead-slot the next turn. Also F2 (token overflow after a consumed slot), F3 (passage packing) and F4 (incomplete `TurnLimits`). Dispositions (central owner, 2026-12-05):

| ID | Disposition |
| --- | --- |
| **F1** (High) | **Fixed structurally.** `checkWriterContext` runs the real `assembleModelContext` with all W1 caps. Notes and profile may contain no control characters except `\n`/`\t` (passages already could not). The code test covers maximum instructions. Caps: raw 320 KiB, assembled 640 KiB. Hand figures are demoted to estimates |
| F2 | **Fixed.** A tokenizer-free token bound (UTF-8 content bytes ≤ 150,000 ≥ tokens) is checked at `startStory` (nothing created) and in `validateProposal` (retryable). `context_too_large` becomes defensive-only, and the T0-settles-to-zero proof case is added |
| F3 | **Fixed.** Packing uses the same check: newest-first selection, oldest-first presentation, an "N earlier passages omitted" line |
| F4 | **Fixed.** Every `TurnLimits` field named. Output raised to 48,000/49,000 for CJK headroom; wrap-up suppression stays required |
| Doc sync | Ownership map fence row updated (share lock, injected port) |

## Re-review 05 (narrow, at `f7d34c263`)

F1–F3 partially closed. **N1 (High):** the invariant did not worst-case the parts that vary between turns: option text, the instructions version and the omission line. N2 (Medium): "tokens ≤ bytes" does not hold for normalizing tokenizers, and there was no template overhead. F4: `maxToolAttempts` was missing. Dispositions (central owner, 2026-12-05):

| ID | Disposition |
| --- | --- |
| **N1** (High) | **Fixed.** The reserve context pads instructions to the 12 KiB maximum (wrap-up included), uses a 300-unit worst-escaping option placeholder (options also control-character-free) and a worst-case omission line. "Model-visible content" is defined as L2 (instructions + wrapper content) |
| N2 | **Fixed.** Bound lowered to 140,000. It is valid only on qualified byte-level non-normalizing routes; C01 route qualification checks this, and 11,000 tokens of overhead are reserved. `context_too_large` is restated as a guard for unqualified routes |
| F4 | **Fixed:** `maxToolAttempts` 0 |

## Re-review 06 (narrow, at `9661a35b3`): **DEFENDED**

N1 **CLOSED** (worst-case reserve holds; `"` confirmed as the worst-escaping legal character). N2 **CLOSED** (route-qualified bound honest; all `TurnLimits` valid against `limits.ts`). No open Critical/High. Non-blocking findings, fixed in the commit that publishes this section:

| ID | Disposition |
| --- | --- |
| Medium: proof case 1 contradicted the bound (CJK maximum + escape-heavy notes exceed 140,000) | **Fixed:** case uses ordinary text; a separate at-bound / one-over case added. A maximal CJK prompt leaves less room for escape-heavy notes; this is accepted, because the outcome is retryable `output_invalid` and empty notes always pass |
| Low: reserve inputs unnamed (`mission`, `previousTurnsOmitted`, status-line digits) | **Fixed:** the reserve uses the longest variant of each |

## Committee verdict

**First-playable set DEFENDED** at the commit that publishes this section: CAM E1-FIRST-PLAYABLE r3, FND FIRST-CONSUMER r2, STO E1-PROFILES, DOM OWNERSHIP-MAP; LIB E1-MANAGED is off the path. It took six independent rounds from fresh reviewers with no author context. Unverified items handed forward:
- the Usage readback treating a T2-committed in-flight send as unresolved (to verify in Usage source at construction planning);
- the C01 route qualification (byte-level tokenizer, 200k window, overhead estimate);
- native PostgreSQL and Temporal behavior (proof cases NOT RUN).

**Next:** owner visual decision briefing for ratification.
