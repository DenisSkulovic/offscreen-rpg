# FND-D01 | Checkpoint 04: Story Play as first consumer

**Standing:** author candidate, 2026-12-05, by the Wave V central owner (Claude Code), who now holds FND-D01. Baseline `main` `6186ce758`. This refreshes the consumer map after the [central convergence](../../committee/domain-wave-v/portfolio-convergence.md) and binds FND's existing proposals to the concrete [CAM first-playable E1](../campaign/E1-FIRST-PLAYABLE.md). [E1-DRAFT](E1-DRAFT.md) §9 (exact-wire sequence) and §10 (privacy, start recovery, effect identity) are **unchanged and still binding**: this checkpoint only maps them onto the real consumer and closes the numbers they left open. **Not defended, ratified or commissioned.** No provider call, financial activation, lane widening or native operation. C01, H01, H02, USG `reported_conflict`, AUTHZ-M01/M02, OBJ/DOC and the AuthN transaction correction all remain held where they are.

## 1. Consumer map, corrected

| Before (FND checkpoints 1–3) | Now |
| --- | --- |
| Campaign admits; Storyteller is the SQL-free creative executor | **Story Play** admits, owns the writer, composes generation and publishes. Storyteller is profiles only (C5) |
| `campaign_operations` holds the task and its Run binding | `story_operations` (consumed slot) + **`story_attempts`** (one execution each; Run binding, seal and status per attempt) |
| Optional mission-scoped Workspace for drafts | No Workspace in the first slice. Writer notes are documents in the managed story collection (C6). Task Workspace arrives with the tool-using writer W2 |
| Library pins private to one owner | Built-in profiles are public. In E1, the story's own managed collection is the only source |
| SQL-free closure forced port injection | It still applies to Story Play's **workflow** entry. Activities are ordinary Node code importing the bound seams. Storyteller's SQL-free rule is retired (C5) |

## 2. One attempt = one Usage task envelope

The §9 sequence is applied per **attempt**, because an attempt is the unit that runs, fails or succeeds.

1. **Admission** (`choose`, `startStory` or `tryAgain`, in Story Play's SQL transaction) checks ENT eligibility through the existing pure eligibility function, with no charge. It inserts the attempt `admitted`. There is no finance lock in the domain transaction.
2. **The Activity binds the Run:** under the story lock it records the exact `(namespace, workflowId, runId)` once (§10 start recovery).
3. **T0** opens the attempt's Usage envelope with the explicitly associated solo payer: the user's own account, through the §10 association offer. The envelope is sized to the route's maximum for one W1 step, and is opened after the Run is bound, in a separate finance-first transaction.
4. **One W1 step** runs `runTurn` (`maxSteps: 1`, object terminal) through the guarded native fetch, with T1/T2 inside it, exactly as in §9.
5. **Close/settle** the envelope, then validate, prepare text outside SQL, **seal** and **publish** (CAM §5).

Each attempt has its own envelope. Try again opens a **new** envelope; it never reuses or replenishes the failed one. A failed attempt's actual incurred expense stays settled against the payer.

**Try again cost display (O2):** show the envelope maximum for one W1 step on the selected route, as "up to *N* credits". Usage policy computes this before admission from route price × the step's maximum input and output tokens. It is the honest upper bound, not a quote of the actual charge. In the provider-free lane (`synthetic_only`) it displays as zero and no money moves.

## 3. Context capacity for W1 (closing STO-F01)

This is a dedicated, code-owned writer context profile, validated at trusted assembly and bound to the attempt by version and digest, following the §10 `resolveCaps(overrides, ceiling)` proposal. The fixture defaults stay unchanged for every other consumer.

| Part | Raw bound | Worst-case serialized | Rule |
| --- | --- | --- | --- |
| Trusted instructions (code-owned) | 8 KiB | 8 KiB | Fixed per definition version |
| Story Prompt (verbatim) | 72,000 B (24,000 UTF-16) | ≈ 144 KiB (control-character escaping, measured in §10) | **Mandatory, never truncated** |
| Profile Markdown | 8 KiB | ≈ 48 KiB | Mandatory |
| Chosen option + status lines | 1 KiB | 2 KiB | Mandatory |
| Writer notes (all) | **32 KiB total per story** | ≈ 32 KiB (model output is validated free of control characters except `\n` and `\t`) | Mandatory; the cap is enforced when a publication is validated, so it can never be exceeded later |
| Passages | — | the remainder | Newest-first full passages until the remainder is used; then the first paragraph of every older passage, oldest-first, as an outline, until full |
| **Assembled initial context** | | **≤ 256 KiB serialized** | The mandatory parts' worst case ≈ 234 KiB fits. Typical prompts leave far more room for passages |
| **Output** | | ≤ 16,000 tokens | Must cover the output schema maxima (40 paragraphs, 8 options, note changes) |

- **Refusal, not truncation:** if the mandatory parts do not fit, admission refuses before any spend. With the bounds above this cannot happen.
- **Route requirement:** the selected route must have a context window of at least **128k tokens** plus the output allowance. 256 KiB of the worst escaped text is a byte bound, not a token count; Models validates actual token maxima from route facts (§9 step 3). The route and price revision remain C01 choices.
- **Notes cap:** 32 KiB is W1's working limit. W2 reads notes and the manuscript on demand through tools, which removes the need to load everything at once.

## 4. Durable execution (C8 + O2)

- **Workflow** `story-turn:<operationId>:<attempt>` carries IDs only. The **Activity** `runNarrativeTurn`:
  - `maximumAttempts: 1`, `startToCloseTimeout` 10 min;
  - heartbeats carry IDs only;
  - returns a safe status and IDs.
- **Start reconciliation** uses a **native Temporal Schedule** (every minute) that runs a small Story Play `reconcileStarts` Workflow. Its Activity performs CAM's bounded query (oldest admitted attempts first, capped batch) and starts each turn Workflow with duplicate refusal. Native scheduling, so no custom scheduler or lease. The API also attempts an immediate start after commit, for latency only.
- **Recovery after a lost Activity:**
  1. The bound-Run readback asks Usage for the envelope state and Story Play for a seal.
  2. If a seal exists, publish it.
  3. If there is no seal and Usage is settled (known no-send or settled charge), mark the attempt `failed`, so Try again becomes available.
  4. If Usage is unresolved, the attempt stays `unknown` and the player sees "still resolving".

  An operator reconciliation path through existing Usage recovery resolves long-unknown attempts; the system never guesses.
- **Delivery:** complete-only results, with read-only status polling by the client. No streaming in the first playable.
- **Privacy (STO-F03):** prompt, profile, passages, notes and proposal never enter Workflow input, result, heartbeat, memo, query, search attributes or logs. The Activity loads them from SQL and object storage. A planted-sentinel test over decoded history is part of proof.

**Why C over per-step durability (decision record for defense):** W1 is one model step, so per-step durability would resume nothing. Option C needs no experimental external-storage payload codec (option B) and no custom checkpoint protocol (option D). Its one cost, that a lost in-flight attempt cannot resume, is covered honestly by O2's explicit Try again. Revisit per-step durability (Wave IV option-4 / B) when W2's multi-step missions make losing work costly. That trigger is recorded in the backlog.

## 5. What each existing owner must provide

| Owner | Needed for first playable | Already proposed in |
| --- | --- | --- |
| Agents | Trusted context profile/ceiling propagation (`resolveCaps(overrides, ceiling)`); W1 uses no tools, so the fourth-argument effect key is **not** needed until W2 | §10 STO-F01 |
| Models | Node-only bound `generateStep` with guarded native fetch, strict output-schema binding by digest, raw usage capture | §9 steps 3–6 |
| Usage | Node-only custody seam (T0/T1/T2/close/readback) bound to Story Play's named attempt check; envelope-maximum quote for Try again; solo payer association | §9, §10 |
| Entitlements | Pure eligibility per attempt admission | ENT-D01 |
| Temporal host | Worker registers Story Play workflows, activities and the Schedule; namespace and retention configuration | §10, H02 |

All of this lands in **provider-free** form first (`synthetic_only` lane and synthetic transport). A real external route is a separate C01 activation decision, including nominally free inference.

## 6. Proof additions (NOT RUN)

| Case | Expected |
| --- | --- |
| Maximum prompt (U+0001 × 24,000) + 8 KiB profile + 32 KiB notes | Assembles ≤ 256 KiB; exact roundtrip; nothing truncated |
| Notes total would exceed 32 KiB in a proposal | Validation failure → attempt `failed`, nothing published |
| Kill the Activity before T1, after T2 before the response, and after the seal | Released / held until settled → `failed` / published once |
| Try again after a settled failure | New envelope; the old one is untouched; the cost display equals the envelope maximum |
| Try again while Usage is unknown | Refused |
| Schedule-driven reconciliation with a crash between commit and start | The turn starts exactly once within the deadline; after the deadline, `failed` with no Run bound |
| Decoded Workflow history sentinel scan | No private text |

## 7. Remaining

- Models, Usage and Agents confirm the exact seam names during construction planning (no new design needed).
- Owner/C01: the route choice for real play, later.
- **Independent defense** of this checkpoint together with CAM E1-FIRST-PLAYABLE, LIB E1-MANAGED and STO E1-PROFILES. Defense focus: the financial envelope per attempt, privacy and option C.
