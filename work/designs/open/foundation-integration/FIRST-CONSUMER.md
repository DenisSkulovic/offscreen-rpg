# FND-D01 | Checkpoint 04: Story Play as first consumer

**Standing:** author candidate **revision 2** (after [independent review 01](../../committee/domain-wave-v/first-playable-review-01.md): H1, M3–M6), 2026-12-05, by the Wave V central owner (Claude Code), who now holds FND-D01. Baseline `main` `6186ce758`. This refreshes the consumer map after the [central convergence](../../committee/domain-wave-v/portfolio-convergence.md) and binds FND's existing proposals to the concrete [CAM first-playable E1](../campaign/E1-FIRST-PLAYABLE.md). [E1-DRAFT](E1-DRAFT.md) §9 (exact-wire sequence) and §10 (privacy, start recovery, effect identity) are **unchanged and still binding**: this checkpoint only maps them onto the real consumer and closes the numbers they left open. **Not defended, ratified or commissioned.** No provider call, financial activation, lane widening or native operation. C01, H01, H02, USG `reported_conflict`, AUTHZ-M01/M02, OBJ/DOC and the AuthN transaction correction all remain held where they are.

## 1. Consumer map, corrected

| Before (FND checkpoints 1–3) | Now |
| --- | --- |
| Campaign admits; Storyteller is the SQL-free creative executor | **Story Play** admits, owns the writer, composes generation and publishes. Storyteller is profiles only (C5) |
| `campaign_operations` holds the task and its Run binding | `story_operations` (consumed slot) + **`story_attempts`** (one execution each; Run binding, seal and status per attempt) |
| Optional mission-scoped Workspace for drafts | No Workspace and no managed collection in the first slice. Passage and notes are immutable Text Versioning refs on the publication row (review M8). Task Workspace arrives with W2 |
| Library pins private to one owner | No collection sources in E1; built-in profiles are public |
| SQL-free closure forced port injection | It still applies to Story Play's **workflow** entry. Activities are ordinary Node code importing the bound seams. Storyteller's SQL-free rule is retired (C5) |

## 2. One attempt = one Usage task envelope

The §9 sequence is applied per **attempt**, because an attempt is the unit that runs, fails or succeeds.

1. **Admission** (`choose`, `startStory` or `tryAgain`, in Story Play's SQL transaction) checks ENT eligibility (pure function, no charge) and inserts the attempt `admitted`. For Try again it also records the consented maximum and price revision. There is no finance lock in the domain transaction.
2. **The Activity binds the Run:** under the story lock it moves the attempt `admitted → running`, recording the exact Run, only before the start deadline ([CAM §5](../campaign/E1-FIRST-PLAYABLE.md#5-attempt-state-machine-and-fencing-review-h1-m2-m5)).
3. **T0** opens the attempt's Usage envelope with the explicitly associated solo payer (the user's own account, through the §10 association offer).
   - The transaction is finance-first. After the finance locks it calls the injected liveness port, Story Play's SQL-only **`checkAttemptLive(tx, attempt, runId)`**, which reads the attempt row **`FOR SHARE`** and requires `status='running' AND run_id=<own>`. The share lock makes a concurrent fence UPDATE wait until T0 commits (review 02 N1). Lock order stays finance → attempt row; the fence never touches finance tables.
   - The envelope is sized to the route's maximum for one W1 step. If a consented maximum exists and the envelope is larger, T0 refuses.
4. **One W1 step** runs `runTurn` through the guarded native fetch, with T1/T2 inside it, exactly as in §9. **T2 also runs `checkAttemptLive`**: a fenced attempt cannot be authorized to send.
5. **Close/settle** the envelope; then validate, prepare text refs outside SQL, **seal** (a compare-and-set on `running` plus the own Run), and **publish** (CAM §6). On a known failure, settle first, then `running → failed(code)`.

Each attempt has its own envelope. Try again opens a **new** envelope; it never reuses or replenishes the failed one. A failed attempt's actual incurred expense stays settled against the payer.

**Try again cost display (O2, review M4):** show the envelope maximum for one W1 step on the current route and price revision, as "up to *N* credits". Usage policy computes it from route price × the step's maximum input and output tokens. The client sends back the displayed maximum and price revision; Story Play stores them on the attempt; T0 refuses a larger envelope. In the provider-free lane (`synthetic_only`) it displays as zero.

## 3. Context capacity for W1 (closing STO-F01)

This is a dedicated, code-owned writer context profile, validated at trusted assembly and bound to the attempt by version and digest, following the §10 `resolveCaps(overrides, ceiling)` proposal. The fixture defaults stay unchanged for every other consumer.

**Measure (reviews 03–04):** every size rule is checked by **running Agents' real `assembleModelContext` with the exact W1 caps and limits**, never by hand arithmetic. Agents escapes the labeled packet once into `userInput` (raw cap) and twice more in its wrapper and final measure (assembled cap). Figures here are sizing estimates only.

| Part | Raw bound | Characters allowed |
| --- | --- | --- |
| Trusted instructions (code-owned) | 8 KiB | Code-owned |
| Story Prompt (verbatim, mandatory, never truncated) | 24,000 UTF-16 units | Any well-formed text, NUL included (exact codec) |
| Profile Markdown (built-in, operator-published) | 8 KiB | **No control characters except `\n` and `\t`** (validated at publish) |
| Chosen option, status lines, packet labels | ≤ 300-unit option + code-owned lines | Validated model output / code-owned |
| Writer notes (one document) | ≤ 16 KiB UTF-8 | **No control characters except `\n` and `\t`** (`validateProposal`, like passages) |
| Passages | — | Already validated free of control characters except `\n` |

**The admission invariant (closes N3b/F1/F2; review 05 N1/N2):** `checkWriterContext(prompt, profile, notes)` assembles a **worst-case reserve context** and must succeed. The reserve uses:
- the exact prompt, profile and notes;
- **instructions padded to the full W1 `instructionsBytes` maximum (12 KiB)**, including any wrap-up text, instead of the deployed instructions;
- a **chosen-option placeholder of 300 units of the worst-escaping legal character** (`"`). Options are also validated free of control characters.
- a worst-case **"N earlier passages omitted"** line, the longer `mission` variant, `previousTurnsOmitted` set, and the longest variant of every code-owned status line (maximum digit counts), all covered by the instructions code test;
- no passages.

It then makes two checks:
1. It calls the real `assembleModelContext` with the W1 caps, so every cap (`missionInputBytes`, `instructionsBytes`, `initialBytes`) is enforced.
2. **Token bound:** the UTF-8 bytes of the **model-visible content** must be ≤ `W1_INPUT_TOKEN_BOUND` (**140,000**). Model-visible content means the instructions string plus the wrapper message content string that Agents sends to the provider (escape level L2 in source).
   - This bounds tokens only on **byte-level BPE routes without Unicode normalization**, where a token never covers less than one byte. NFKC-style tokenizers can expand text.
   - **Route qualification (C01) must confirm that tokenizer property** and a window ≥ 140,000 + 49,000 output + 11,000 template and schema overhead = **200k tokens**.

**Where it runs:**
- **`startStory`, before any insert.** A failure is a validation error and nothing is created. In practice it rejects only prompts dense with escaped characters. A 24,000-unit prompt of ordinary text in any script passes.
- **`validateProposal`, with the proposed notes.** A failure is `output_invalid`, retryable: the writer can shorten its notes.

Every part that can vary later is reserved at its maximum: options, instructions and the omission line. Prompt and profile pin are fixed in E1. A **code test** asserts that the real instructions plus wrap-up fit inside the 12 KiB reserve. So a story that passed admission can never fail a later turn on its mandatory parts.

**Passage packing:** Story Play adds passages with the same `checkWriterContext` against all caps and the token bound. It selects newest-first: full passages, then stored `outline` lines. It presents them oldest-first, and prefixes a code-owned line *"N earlier passages omitted"* when the oldest outlines do not fit.

| Agents setting (W1 writer profile) | Value |
| --- | --- |
| `missionInputBytes` (raw `userInput`) | **320 KiB** (the token bound binds first; this is headroom) |
| `instructionsBytes` | 12 KiB |
| `initialBytes` (assembled) | **640 KiB** |
| `maxSteps` / `maxCallsPerStep` | 1 / 1 (single final-only step, wrap-up suppressed) |
| `maxToolInputBytes` / `maxToolResultBytes` / `maxCumulativeToolResultBytes` | 1 each (W1 has no tools; `limits.ts` requires nonzero values) |
| `maxToolAttempts` | 0 |
| `finalOutputTokens` / `maxCumulativeOutputTokens` | **48,000 / 49,000** (headroom for 24,000 CJK units plus notes) |
| `maxCumulativeInputTokens` | 151,000 (token bound + 11,000 overhead) |
| `finalTimeReserveMs` / `deadlineAt` | 30,000 / Run start + `TURN_ACTIVITY_TIMEOUT` − 60 s |

- **Mapping onto Agents:** the whole story packet goes into **one** `AdmittedTurn.userInput` as labeled JSON. `mission` is a short code-owned string (`open` / `continue`); `overview` and `completedTurns` are unused. Today `CONTEXT_CAPS.missionInputBytes` is 2 KiB and `resolveCaps` only lowers caps, so this **requires an Agents change**, as in §5.
- **Route requirement:** a qualified byte-level, non-normalizing tokenizer with a context window ≥ 200k tokens (see the token bound above). The route and price revision remain C01 choices.
- **Defensive outcome:** `context_too_large` stays defined: blocked, not retryable, story readable, T0 settled to zero. It is not reachable on a qualified route; it guards against a route that does not meet the qualification. A route change is a C01 decision that must re-verify the qualification.
- **Notes cap:** 16 KiB is W1's working limit. W2 reads documents on demand through tools.

## 4. Durable execution (C8 + O2)

- **Workflow** `story-turn:<operationId>:<attempt>` carries IDs only. The **Activity** `runNarrativeTurn`:
  - `maximumAttempts: 1`, `startToCloseTimeout` = **`TURN_ACTIVITY_TIMEOUT` (10 min)**, the single constant that reconcile also uses (fence when `running_since` < now − `TURN_ACTIVITY_TIMEOUT` − 2 min);
  - heartbeats carry IDs only;
  - returns a safe status and IDs.
- **Start reconciliation** uses a **native Temporal Schedule** (every minute) that runs a small Story Play `reconcileStarts` Workflow. Its Activity performs CAM's bounded query (oldest admitted attempts first, capped batch) and starts each turn Workflow with duplicate refusal. Native scheduling, so no custom scheduler or lease. The API also attempts an immediate start after commit, for latency only.
- **Schedule policy (review L3):** overlap SKIP, catch-up of one interval, start deadline 15 min after admission.
- **Recovery after a lost Activity** follows the [CAM attempt state machine](../campaign/E1-FIRST-PLAYABLE.md#5-attempt-state-machine-and-fencing-review-h1-m2-m5) (review H1).
  - Drivers: the Workflow's catch path runs a non-effectful, retryable `resolveAttempt` Activity, and the reconcile job also scans `running` attempts whose Run is closed or older than the timeout plus a margin.
  - Recovery **fences first** (`running → unknown`), then reads Usage. Because T0 and T2 check liveness, readback after the fence is conclusive.
  - If a seal exists, publish it. If the envelope is settled and nothing was sealed, mark `failed(abandoned)`. If Usage is unresolved, stay `unknown`, with an operator path through existing Usage recovery.
- **Delivery:** complete-only results, with read-only status polling by the client. No streaming in the first playable.
- **Privacy (STO-F03, review M6):** prompt, profile, passages, notes and proposal never enter Workflow input, result, heartbeat, memo, query, search attributes, **failure payloads** or logs. Activities throw only code-bearing `ApplicationFailure` with no message text or cause chain. A planted-sentinel test over decoded history covers success, validation failure, timeout and lost-Activity paths.

**Why C over per-step durability (decision record for defense):** W1 is one model step, so per-step durability would resume nothing. Option C needs no experimental external-storage payload codec (option B) and no custom checkpoint protocol (option D). Its one cost, that a lost in-flight attempt cannot resume, is covered honestly by O2's explicit Try again. Revisit per-step durability (Wave IV option-4 / B) when W2's multi-step missions make losing work costly. That trigger is recorded in the backlog.

## 5. What each existing owner must provide

| Owner | Needed for first playable | Already proposed in |
| --- | --- | --- |
| Agents (**required change**, review M3) | A trusted, code-owned context ceiling (`resolveCaps(overrides, ceiling)`, plus `TurnDefinition` propagation) setting the W1 caps and every `TurnLimits` field in the §3 table. `assembleModelContext` is already pure; Story Play calls it with the W1 profile in `checkWriterContext` and reads its success or its refusal code. **No `WRAP_UP_INSTRUCTION` for single-step definitions.** W1 uses no tools, so the fourth-argument effect key waits for W2 | Proposed §10; now required |
| Models | Node-only bound `generateStep` with guarded native fetch, strict output-schema binding by digest, raw usage capture | §9 steps 3–6 |
| Usage | Node-only custody seam (T0/T1/T2/close/readback) that accepts an injected **attempt-liveness port** (Story Play supplies `checkAttemptLive`; Usage never imports `domain/*`, review 03 N7) and calls it inside T0 and T2. Recovery's Usage readback runs in its own transaction, never while holding the story lock; envelope-maximum quote with price revision; refuse above the consented maximum; solo payer association | §9, §10; fence is new |
| Entitlements | Pure eligibility per attempt admission | ENT-D01 |
| Temporal host | Worker registers Story Play workflows, activities and the Schedule; namespace and retention configuration | §10, H02 |

All of this lands in **provider-free** form first (`synthetic_only` lane and synthetic transport). A real external route is a separate C01 activation decision, including nominally free inference.

## 6. Proof additions (NOT RUN)

| Case | Expected |
| --- | --- |
| 24,000-unit CJK prompt + 8 KiB ordinary profile + 16 KiB ordinary notes + reserve | `checkWriterContext` passes; real assembly succeeds under every cap; exact roundtrip; nothing truncated |
| Inputs tuned to land exactly at the 140,000 bound, then one byte over (escape-heavy notes) | At the bound: passes. One over: `output_invalid` (retryable; empty notes always pass) |
| 24,000 × U+0001 prompt | `startStory` refuses (token bound) with nothing created |
| Notes containing a control character other than `\n`/`\t`, or over the bound | `output_invalid`, retryable; nothing published |
| Instructions at their maximum size | Code test: real instructions plus wrap-up fit the 12 KiB reserve |
| Prompt and notes accepted at the bound; next turn picks a 300-quote option after an instructions deploy within the reserve; omission line present | Assembly and token bound pass; turn proceeds |
| History longer than fits | Newest passages full, then outlines, then "N earlier passages omitted"; assembly succeeds |
| Route window below the bound (synthetic) | `failed(context_too_large)`; no retry offered; T0 envelope settles to zero |
| Notes would exceed 16 KiB in a proposal | Validation failure → attempt `failed`, nothing published |
| Kill the Activity before T1, after T2 before the response, and after the seal | Released / held until settled → `failed` / **reconcile publishes the sealed attempt exactly once** |
| Hold T0 open mid-transaction (after `checkAttemptLive`), then run the fence | The fence UPDATE blocks until T0 commits; the readback then sees the envelope → stays `unknown` until settled; no attempt 2 overlaps |
| Try again after a settled failure | New envelope; the old one is untouched; the cost display equals the envelope maximum |
| Try again while Usage is unknown | Refused |
| Schedule-driven reconciliation with a crash between commit and start | The turn starts exactly once within the deadline; after the deadline, `failed` with no Run bound |
| Decoded Workflow history sentinel scan | No private text |

## 7. Remaining

- Models, Usage and Agents confirm the exact seam names during construction planning (no new design needed).
- Owner/C01: the route choice for real play, later.
- **Independent defense** of this checkpoint together with CAM E1-FIRST-PLAYABLE, LIB E1-MANAGED and STO E1-PROFILES. Defense focus: the financial envelope per attempt, privacy and option C.
